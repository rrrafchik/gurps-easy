import { createServer as createHttpServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  getConfiguredDatabasePath,
  initializeDatabase
} from './database.js';
import { handleAuthRequest } from './auth/routes.js';
import { handleMasterActivationRequest } from './auth/master-activation.js';
import { handleCampaignsRequest } from './campaigns/routes.js';
import { handleCampaignInvitationRequest } from './campaigns/invitations.js';

const PROJECT_ROOT = fileURLToPath(new URL('../', import.meta.url));
const DEFAULT_HOST = '0.0.0.0';
const DEFAULT_PORT = 8000;
const PUBLIC_FILES = new Map([
  ['/', 'index.html'],
  ['/index.html', 'index.html'],
  ['/src/app.js', 'src/app.js'],
  ['/src/auth/auth-api.js', 'src/auth/auth-api.js'],
  ['/src/campaigns/campaigns-api.js', 'src/campaigns/campaigns-api.js'],
  ['/src/campaigns/activation-api.js', 'src/campaigns/activation-api.js'],
  ['/src/data/campaign-store.js', 'src/data/campaign-store.js'],
  ['/src/ui/events.js', 'src/ui/events.js'],
  ['/src/ui/clipboard.js', 'src/ui/clipboard.js'],
  ['/src/ui/render.js', 'src/ui/render.js'],
  ['/src/styles/main.css', 'src/styles/main.css']
]);
const CONTENT_TYPES = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8']
]);
const shutdownByServer = new WeakMap();

function closeApplication(server, database) {
  const existingShutdown = shutdownByServer.get(server);
  if (existingShutdown) return existingShutdown;

  const shutdown = new Promise((resolveShutdown, rejectShutdown) => {
    const closeDatabase = (serverError) => {
      let databaseError;
      try {
        if (database.isOpen) database.close();
      } catch (error) {
        databaseError = error;
      }

      const error = serverError ?? databaseError;
      if (error) rejectShutdown(error);
      else resolveShutdown();
    };

    if (!server.listening) {
      closeDatabase();
      return;
    }

    server.close((error) => closeDatabase(error));
  });

  shutdownByServer.set(server, shutdown);
  return shutdown;
}

export function installShutdownHandlers(server, database) {
  const close = () => closeApplication(server, database);
  const handleSignal = () => {
    close().then(
      () => console.log('Сервер остановлен.'),
      (error) => console.error('Не удалось корректно остановить сервер.', error)
    );
  };

  process.once('SIGINT', handleSignal);
  process.once('SIGTERM', handleSignal);
  return close;
}

function sendJson(response, statusCode, body) {
  response.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  });
  response.end(JSON.stringify(body));
}

function isPrivateIPv4(address) {
  const octets = address.split('.').map(Number);
  return octets.length === 4 && (
    octets[0] === 10 ||
    (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) ||
    (octets[0] === 192 && octets[1] === 168)
  );
}

export function getLocalNetworkAddresses() {
  const addresses = [];
  for (const interfaces of Object.values(networkInterfaces())) {
    for (const network of interfaces ?? []) {
      const isIPv4 = network.family === 'IPv4' || network.family === 4;
      if (isIPv4 && !network.internal && isPrivateIPv4(network.address)) {
        addresses.push(network.address);
      }
    }
  }
  return [...new Set(addresses)];
}

export function createApplicationServer({
  database,
  projectRoot = PROJECT_ROOT
} = {}) {
  if (!database) {
    throw new TypeError('Для HTTP-сервера требуется подключение к SQLite.');
  }

  return createHttpServer(async (request, response) => {
    let pathname;
    try {
      pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    } catch {
      sendJson(response, 400, { error: 'Некорректный URL запроса.' });
      return;
    }

    if (pathname === '/api/health') {
      if (request.method !== 'GET') {
        response.writeHead(405, { Allow: 'GET' }).end();
        return;
      }

      try {
        database.prepare('SELECT 1').get();
        const schemaVersion = database.prepare('PRAGMA user_version').get().user_version;
        sendJson(response, 200, {
          status: 'ok',
          server: 'ok',
          database: 'ok',
          schemaVersion
        });
      } catch (error) {
        console.error('Проверка SQLite завершилась ошибкой.', error);
        sendJson(response, 503, { status: 'error', server: 'ok', database: 'unavailable' });
      }
      return;
    }

    if (await handleAuthRequest(request, response, { database })) return;
    if (await handleMasterActivationRequest(request, response, { database })) return;
    if (await handleCampaignInvitationRequest(request, response, { database })) return;
    if (await handleCampaignsRequest(request, response, { database })) return;

    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(405, { Allow: 'GET, HEAD' }).end();
      return;
    }

    const relativePath = PUBLIC_FILES.get(pathname);
    if (!relativePath) {
      sendJson(response, 404, { error: 'Не найдено.' });
      return;
    }

    try {
      const filePath = resolve(projectRoot, relativePath);
      const content = await readFile(filePath);
      response.writeHead(200, {
        'Content-Type': CONTENT_TYPES.get(extname(filePath)) ?? 'application/octet-stream',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff'
      });
      response.end(request.method === 'HEAD' ? undefined : content);
    } catch (error) {
      console.error(`Не удалось прочитать frontend-файл ${relativePath}.`, error);
      sendJson(response, 500, { error: 'Не удалось загрузить приложение.' });
    }
  });
}

export async function startServer(options = {}) {
  const host = options.host ?? DEFAULT_HOST;
  const port = options.port ?? Number(process.env.PORT ?? DEFAULT_PORT);
  const databasePath = options.databasePath ?? getConfiguredDatabasePath();
  const projectRoot = options.projectRoot ?? PROJECT_ROOT;
  const databaseTimeout = options.databaseTimeout ?? 5000;
  const mayTryNextPort = options.port === undefined && process.env.PORT === undefined;

  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new RangeError('Порт должен быть числом от 0 до 65535.');
  }

  const database = initializeDatabase({ databasePath, timeout: databaseTimeout });
  const server = createApplicationServer({ database, projectRoot });
  let selectedPort = port;

  for (let attempt = 0; ; attempt += 1) {
    try {
      await new Promise((resolveListen, rejectListen) => {
        const cleanup = () => {
          server.off('error', onListenError);
          server.off('listening', onListening);
        };
        const onListenError = (error) => {
          cleanup();
          rejectListen(error);
        };
        const onListening = () => {
          cleanup();
          server.on('error', (error) => {
            console.error('Ошибка HTTP-сервера после запуска.', error);
            closeApplication(server, database).catch((closeError) => {
              console.error('Не удалось освободить ресурсы после ошибки HTTP-сервера.', closeError);
            });
          });
          resolveListen();
        };

        server.once('error', onListenError);
        server.once('listening', onListening);
        try {
          server.listen(selectedPort, host);
        } catch (error) {
          cleanup();
          rejectListen(error);
        }
      });
      break;
    } catch (error) {
      const canRetry = mayTryNextPort && error.code === 'EADDRINUSE' && attempt < 10;
      if (!canRetry) {
        database.close();
        throw error;
      }

      console.warn(`Порт ${selectedPort} занят; пробую порт ${selectedPort + 1}.`);
      selectedPort += 1;
    }
  }

  const address = server.address();
  return {
    server,
    database,
    host,
    port: typeof address === 'object' && address ? address.port : selectedPort
  };
}

async function run() {
  const { server, database, port } = await startServer();
  console.log(`GURPS Easy запущен: http://localhost:${port}`);

  const networkAddresses = getLocalNetworkAddresses();
  if (networkAddresses.length > 0) {
    console.log('Адреса для устройств в домашней сети:');
    for (const address of networkAddresses) {
      console.log(`  http://${address}:${port}`);
    }
  } else {
    console.log('Локальные IPv4-адреса не обнаружены.');
  }
  console.log('Для остановки сервера нажмите Ctrl+C.');

  installShutdownHandlers(server, database);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  run().catch((error) => {
    console.error('Не удалось запустить GURPS Easy.', error);
    process.exitCode = 1;
  });
}
