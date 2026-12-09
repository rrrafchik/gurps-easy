import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer as createNetServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { initializeDatabase } from '../server/database.js';
import { createApplicationServer, startServer } from '../server/index.js';

let temporaryDirectory;
let runningServer;
const childProcesses = new Set();

function waitForChildMessage(child, timeoutMs = 10_000) {
  return new Promise((resolveMessage, rejectMessage) => {
    const timer = setTimeout(() => {
      cleanup();
      rejectMessage(new Error('Тестовый серверный процесс не ответил вовремя.'));
    }, timeoutMs);

    function cleanup() {
      clearTimeout(timer);
      child.off('message', onMessage);
      child.off('error', onError);
      child.off('exit', onExit);
    }

    function onMessage(message) {
      cleanup();
      resolveMessage(message);
    }

    function onError(error) {
      cleanup();
      rejectMessage(error);
    }

    function onExit(code, signal) {
      cleanup();
      rejectMessage(new Error(`Тестовый серверный процесс завершился до ответа (code=${code}, signal=${signal}).`));
    }

    child.once('message', onMessage);
    child.once('error', onError);
    child.once('exit', onExit);
  });
}

function createServerChild(databasePath, timeout = 250) {
  const child = fork(fileURLToPath(new URL('./helpers/server-instance-child.js', import.meta.url)), [
    databasePath,
    String(timeout)
  ], {
    execArgv: [],
    stdio: ['ignore', 'ignore', 'pipe', 'ipc']
  });
  childProcesses.add(child);
  return child;
}

async function stopChild(child) {
  if (!childProcesses.has(child)) return;
  try {
    if (child.exitCode === null && child.signalCode === null) {
      try {
        const stopped = waitForChildMessage(child, 3_000);
        child.send({ type: 'stop' });
        await stopped;
        await waitForChildExit(child, 3_000);
      } catch (error) {
        if (child.exitCode === null && child.signalCode === null) {
          child.kill();
          await waitForChildExit(child, 3_000).catch(() => {});
        }
        throw error;
      }
    }
  } finally {
    childProcesses.delete(child);
  }
}

function waitForChildExit(child, timeoutMs = 10_000) {
  if (child.exitCode !== null || child.signalCode !== null) {
    return Promise.resolve({ code: child.exitCode, signal: child.signalCode });
  }

  return new Promise((resolveExit, rejectExit) => {
    const timer = setTimeout(() => {
      cleanup();
      rejectExit(new Error('Тестовый серверный процесс не завершился вовремя.'));
    }, timeoutMs);

    function cleanup() {
      clearTimeout(timer);
      child.off('exit', onExit);
      child.off('error', onError);
    }

    function onExit(code, signal) {
      cleanup();
      resolveExit({ code, signal });
    }

    function onError(error) {
      cleanup();
      rejectExit(error);
    }

    child.once('exit', onExit);
    child.once('error', onError);
  });
}

function createSignalServerChild(databasePath) {
  const child = fork(fileURLToPath(new URL('./helpers/sigint-server-child.js', import.meta.url)), [
    databasePath
  ], {
    execArgv: [],
    stdio: ['ignore', 'ignore', 'pipe', 'ipc']
  });
  childProcesses.add(child);
  return child;
}

async function closeServer(application) {
  await new Promise((resolveClose) => application.server.close(resolveClose));
  application.database.close();
}

beforeEach(() => {
  temporaryDirectory = mkdtempSync(join(tmpdir(), 'gurps-easy-server-'));
});

afterEach(async () => {
  await Promise.allSettled([...childProcesses].map(stopChild));

  if (runningServer) {
    await closeServer(runningServer);
    runningServer = undefined;
  }

  if (temporaryDirectory) {
    rmSync(temporaryDirectory, { recursive: true, force: true });
    temporaryDirectory = undefined;
  }
});

describe('локальный HTTP-сервер', () => {
  it('запускается, отдаёт frontend и сообщает о доступности SQLite через /api/health', async () => {
    runningServer = await startServer({
      port: 0,
      databasePath: join(temporaryDirectory, 'data', 'test.sqlite')
    });

    assert.ok(runningServer.port > 0);
    assert.equal(runningServer.host, '0.0.0.0');
    assert.equal(runningServer.server.address().address, '0.0.0.0');

    const baseUrl = `http://127.0.0.1:${runningServer.port}`;
    const [healthResponse, pageResponse, appModuleResponse, authModuleResponse, campaignsModuleResponse, activationModuleResponse, storeModuleResponse, clipboardModuleResponse, stylesheetResponse, privateFileResponse] = await Promise.all([
      fetch(`${baseUrl}/api/health`),
      fetch(baseUrl),
      fetch(`${baseUrl}/src/app.js`),
      fetch(`${baseUrl}/src/auth/auth-api.js`),
      fetch(`${baseUrl}/src/campaigns/campaigns-api.js`),
      fetch(`${baseUrl}/src/campaigns/activation-api.js`),
      fetch(`${baseUrl}/src/data/campaign-store.js`),
      fetch(`${baseUrl}/src/ui/clipboard.js`),
      fetch(`${baseUrl}/src/styles/main.css`),
      fetch(`${baseUrl}/server/database.js`)
    ]);

    assert.equal(healthResponse.status, 200);
    assert.deepEqual(await healthResponse.json(), {
      status: 'ok',
      server: 'ok',
      database: 'ok',
      schemaVersion: 2
    });
    assert.equal(pageResponse.status, 200);
    assert.equal(pageResponse.headers.get('cache-control'), 'no-store');
    assert.match(await pageResponse.text(), /GURPS Easy/u);
    assert.equal(appModuleResponse.status, 200);
    assert.equal(appModuleResponse.headers.get('cache-control'), 'no-store');
    assert.equal(authModuleResponse.status, 200);
    assert.equal(campaignsModuleResponse.status, 200);
    assert.equal(activationModuleResponse.status, 200);
    assert.equal(storeModuleResponse.status, 200);
    assert.equal(clipboardModuleResponse.status, 200);
    assert.equal(stylesheetResponse.status, 200);
    assert.equal(privateFileResponse.status, 404);
  });

  it('возвращает HTTP 503 и понятный JSON, если SQLite недоступна', async () => {
    const server = createApplicationServer({
      database: {
        prepare() {
          throw new Error('test database failure');
        }
      }
    });
    const originalConsoleError = console.error;
    console.error = () => {};

    try {
      await new Promise((resolveListen, rejectListen) => {
        server.once('error', rejectListen);
        server.listen(0, '127.0.0.1', resolveListen);
      });

      const { port } = server.address();
      const response = await fetch(`http://127.0.0.1:${port}/api/health`);

      assert.equal(response.status, 503);
      assert.deepEqual(await response.json(), {
        status: 'error',
        server: 'ok',
        database: 'unavailable'
      });
    } finally {
      console.error = originalConsoleError;
      if (server.listening) await new Promise((resolveClose) => server.close(resolveClose));
    }
  });

  it('при ошибке HTTP-сервера после запуска логирует её и закрывает SQLite', async () => {
    runningServer = await startServer({
      host: '127.0.0.1',
      port: 0,
      databasePath: join(temporaryDirectory, 'runtime-error.sqlite')
    });
    const expectedError = new Error('test runtime server error');
    const originalConsoleError = console.error;
    const loggedErrors = [];
    console.error = (...args) => loggedErrors.push(args);

    try {
      const closed = new Promise((resolveClose) => {
        runningServer.server.once('close', resolveClose);
      });
      runningServer.server.emit('error', expectedError);
      await closed;

      assert.equal(runningServer.database.isOpen, false);
      assert.equal(loggedErrors[0][0], 'Ошибка HTTP-сервера после запуска.');
      assert.equal(loggedErrors[0][1], expectedError);
    } finally {
      console.error = originalConsoleError;
    }

    runningServer = undefined;
    const reopenedDatabase = initializeDatabase({
      databasePath: join(temporaryDirectory, 'runtime-error.sqlite')
    });
    reopenedDatabase.close();
  });

  it('штатно обрабатывает SIGINT дочерним процессом и позволяет перезапустить сервер', async () => {
    const databasePath = join(temporaryDirectory, 'sigint.sqlite');
    const child = createSignalServerChild(databasePath);

    try {
      const ready = await waitForChildMessage(child);
      assert.equal(ready.type, 'ready');
      const healthResponse = await fetch(`http://127.0.0.1:${ready.port}/api/health`);
      assert.equal(healthResponse.status, 200);
      assert.equal((await healthResponse.json()).database, 'ok');

      const stoppedMessage = waitForChildMessage(child);
      const exited = waitForChildExit(child);
      if (process.platform === 'win32') {
        // Windows child.kill('SIGINT') forcibly terminates the child. Deliver
        // the Node.js signal event through IPC so the production handler runs.
        child.send({ type: 'sigint' });
      } else {
        child.kill('SIGINT');
      }

      assert.equal((await stoppedMessage).type, 'stopped');
      const exit = await exited;
      assert.equal(exit.code, 0);
      childProcesses.delete(child);

      const database = initializeDatabase({ databasePath });
      assert.equal(database.prepare('SELECT 1 AS connected').get().connected, 1);
      database.close();

      runningServer = await startServer({
        host: '127.0.0.1',
        port: 0,
        databasePath
      });
      const restartedHealth = await fetch(`http://127.0.0.1:${runningServer.port}/api/health`);
      assert.equal(restartedHealth.status, 200);
    } finally {
      await stopChild(child);
    }
  });

  it('не запускает второй экземпляр с той же базой и позволяет стартовать после остановки первого', async () => {
    const databasePath = join(temporaryDirectory, 'shared.sqlite');
    runningServer = await startServer({
      host: '127.0.0.1',
      port: 0,
      databasePath,
      databaseTimeout: 250
    });

    const child = createServerChild(databasePath);
    assert.equal((await waitForChildMessage(child)).type, 'armed');
    const childResultPromise = waitForChildMessage(child);
    child.send({ type: 'start' });
    const childResult = await childResultPromise;

    assert.equal(childResult.type, 'error');
    assert.match(childResult.message, /база SQLite уже используется/iu);
    await stopChild(child);

    await closeServer(runningServer);
    runningServer = undefined;

    runningServer = await startServer({
      host: '127.0.0.1',
      port: 0,
      databasePath,
      databaseTimeout: 250
    });
    assert.ok(runningServer.port > 0);
  });

  it('не меняет явно заданный PORT и освобождает SQLite после неудачного запуска', async () => {
    const portHolder = createNetServer();
    await new Promise((resolveListen, rejectListen) => {
      portHolder.once('error', rejectListen);
      portHolder.listen(0, '127.0.0.1', resolveListen);
    });

    const occupiedPort = portHolder.address().port;
    const databasePath = join(temporaryDirectory, 'failed-start.sqlite');
    const originalPort = process.env.PORT;
    process.env.PORT = String(occupiedPort);

    try {
      await assert.rejects(
        startServer({
          host: '127.0.0.1',
          databasePath,
          databaseTimeout: 250
        }),
        (error) => error.code === 'EADDRINUSE' && error.port === occupiedPort
      );
    } finally {
      if (originalPort === undefined) delete process.env.PORT;
      else process.env.PORT = originalPort;
      await new Promise((resolveClose) => portHolder.close(resolveClose));
    }

    const database = initializeDatabase({ databasePath, timeout: 250 });
    database.close();
  });

  it('повторно запускается после штатного закрытия сервера и SQLite', async () => {
    const databasePath = join(temporaryDirectory, 'restart.sqlite');
    runningServer = await startServer({
      host: '127.0.0.1',
      port: 0,
      databasePath,
      databaseTimeout: 250
    });

    await closeServer(runningServer);
    runningServer = undefined;

    runningServer = await startServer({
      host: '127.0.0.1',
      port: 0,
      databasePath,
      databaseTimeout: 250
    });
    assert.ok(runningServer.port > 0);
  });
});
