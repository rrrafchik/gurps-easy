import { DatabaseSync } from 'node:sqlite';

const databasePath = process.argv[2];
const timeout = Number(process.argv[3] ?? 250);

function send(message, disconnectAfter = false) {
  if (!process.connected) return;
  process.send(message, () => {
    if (disconnectAfter && process.connected) process.disconnect();
  });
}

process.on('message', (message) => {
  if (message?.type === 'probe') {
    let database;
    let opened = false;
    try {
      database = new DatabaseSync(databasePath, { timeout });
      opened = true;
      const count = database.prepare('SELECT count(*) AS count FROM app_metadata').get().count;
      send({ type: 'probe-result', opened, outcome: 'readable', count });
    } catch (error) {
      send({
        type: 'probe-result',
        opened,
        outcome: 'blocked',
        code: error.code,
        errcode: error.errcode
      });
    } finally {
      if (database) database.close();
    }
    return;
  }

  if (message?.type === 'stop') send({ type: 'stopped' }, true);
});

send({ type: 'armed' });
