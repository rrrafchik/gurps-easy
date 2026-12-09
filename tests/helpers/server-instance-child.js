import { startServer } from '../../server/index.js';

const databasePath = process.argv[2];
const databaseTimeout = Number(process.argv[3] ?? 1000);
let application;
let startRequested = false;

function send(message, disconnectAfter = false) {
  if (!process.connected) return;
  process.send(message, () => {
    if (disconnectAfter && process.connected) process.disconnect();
  });
}

async function closeApplication() {
  if (!application) return;

  const { server, database } = application;
  application = undefined;
  await new Promise((resolveClose) => server.close(resolveClose));
  database.close();
}

process.on('message', async (message) => {
  if (message?.type === 'start' && !startRequested) {
    startRequested = true;
    try {
      application = await startServer({
        host: '127.0.0.1',
        port: 0,
        databasePath,
        databaseTimeout
      });
      send({ type: 'started', port: application.port });
    } catch (error) {
      send({ type: 'error', message: error.message });
    }
    return;
  }

  if (message?.type === 'stop') {
    try {
      await closeApplication();
      send({ type: 'stopped' }, true);
    } catch (error) {
      send({ type: 'error', message: error.message }, true);
    }
  }
});

process.on('disconnect', () => {
  void closeApplication();
});

send({ type: 'armed' });
