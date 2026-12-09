import { startServer, installShutdownHandlers } from '../../server/index.js';

const databasePath = process.argv[2];

function send(message) {
  if (!process.connected) return;
  process.send(message);
}

async function main() {
  const application = await startServer({
    host: '127.0.0.1',
    port: 0,
    databasePath
  });
  const close = installShutdownHandlers(application.server, application.database);

  process.once('SIGINT', async () => {
    try {
      await close();
      send({ type: 'stopped' });
      process.disconnect();
    } catch (error) {
      send({ type: 'shutdown-error', message: error.message });
      process.disconnect();
      process.exitCode = 1;
    }
  });

  process.on('message', (message) => {
    if (message?.type === 'sigint') process.emit('SIGINT');
    if (message?.type === 'stop') process.emit('SIGINT');
  });

  send({ type: 'ready', port: application.port });
}

main().catch((error) => {
  send({ type: 'startup-error', message: error.message });
  process.disconnect();
  process.exitCode = 1;
});
