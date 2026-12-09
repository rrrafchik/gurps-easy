import { DatabaseSync } from 'node:sqlite';

const database = new DatabaseSync(process.argv[2], { timeout: 5000 });
database.exec('PRAGMA foreign_keys = ON');

function send(message, disconnectAfter = false) {
  if (!process.connected) return;
  process.send(message, () => {
    if (disconnectAfter && process.connected) process.disconnect();
  });
}

process.on('message', (message) => {
  if (message?.type === 'hold-delete') {
    database.exec('BEGIN IMMEDIATE');
    const result = database.prepare(
      'DELETE FROM campaign_members WHERE campaign_id = ? AND user_id = ?'
    ).run(message.campaignId, message.userId);
    send({ type: 'held', changes: result.changes });
    return;
  }

  if (message?.type === 'queued-delete') {
    send({ type: 'waiting-for-write-lock' });
    database.exec('BEGIN IMMEDIATE');
    const result = database.prepare(
      'DELETE FROM campaign_members WHERE campaign_id = ? AND user_id = ?'
    ).run(message.campaignId, message.userId);
    database.exec('COMMIT');
    send({ type: 'delete-finished', changes: result.changes });
    return;
  }

  if (message?.type === 'commit') {
    database.exec('COMMIT');
    send({ type: 'committed' });
    return;
  }

  if (message?.type === 'stop') {
    if (database.isTransaction) database.exec('ROLLBACK');
    database.close();
    send({ type: 'stopped' }, true);
  }
});

send({ type: 'armed' });
