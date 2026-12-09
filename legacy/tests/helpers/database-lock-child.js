import { initializeDatabase } from '../../server/database.js';

const databasePath = process.argv[2];
const timeout = Number(process.argv[3] ?? 1000);
let database;
let started = false;

function send(message, disconnectAfter = false) {
  if (!process.connected) return;
  process.send(message, () => {
    if (disconnectAfter && process.connected) process.disconnect();
  });
}

process.on('message', (message) => {
  if (message?.type === 'start' && !started) {
    started = true;
    try {
      database = initializeDatabase({ databasePath, timeout });
      const schemaVersion = database.prepare('PRAGMA user_version').get().user_version;
      send({ type: 'started', schemaVersion });
    } catch (error) {
      send({
        type: 'error',
        message: error.message,
        cause: error.cause?.message ?? ''
      });
    }
    return;
  }

  if (message?.type === 'stop') {
    if (database) {
      database.close();
      database = undefined;
    }
    send({ type: 'stopped' }, true);
  }
});

process.on('disconnect', () => {
  if (database) database.close();
});

send({ type: 'armed' });
