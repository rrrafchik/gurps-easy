import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { initializeDatabase } from '../server/database.js';

let temporaryDirectory;
const stoppedChildren = new WeakSet();

function waitForChildMessage(child, timeoutMs = 10_000) {
  return new Promise((resolveMessage, rejectMessage) => {
    const timer = setTimeout(() => {
      cleanup();
      rejectMessage(new Error('Тестовый процесс не ответил вовремя.'));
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
      rejectMessage(new Error(`Тестовый процесс завершился до ответа (code=${code}, signal=${signal}).`));
    }

    child.once('message', onMessage);
    child.once('error', onError);
    child.once('exit', onExit);
  });
}

function waitForChildExit(child, timeoutMs = 10_000) {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
  return new Promise((resolveExit, rejectExit) => {
    const timer = setTimeout(() => {
      cleanup();
      rejectExit(new Error('Тестовый процесс не завершился вовремя.'));
    }, timeoutMs);
    const cleanup = () => {
      clearTimeout(timer);
      child.off('exit', onExit);
      child.off('error', onError);
    };
    const onExit = () => {
      cleanup();
      resolveExit();
    };
    const onError = (error) => {
      cleanup();
      rejectExit(error);
    };
    child.once('exit', onExit);
    child.once('error', onError);
  });
}

function createLockChild(databasePath, timeout = 250) {
  return fork(fileURLToPath(new URL('./helpers/database-lock-child.js', import.meta.url)), [
    databasePath,
    String(timeout)
  ], {
    execArgv: [],
    stdio: ['ignore', 'ignore', 'pipe', 'ipc']
  });
}

function createReadProbeChild(databasePath, timeout = 250) {
  return fork(fileURLToPath(new URL('./helpers/sqlite-read-child.js', import.meta.url)), [
    databasePath,
    String(timeout)
  ], {
    execArgv: [],
    stdio: ['ignore', 'ignore', 'pipe', 'ipc']
  });
}

async function stopLockChild(child) {
  if (stoppedChildren.has(child) || child.exitCode !== null || child.signalCode !== null) return;
  stoppedChildren.add(child);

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

beforeEach(() => {
  temporaryDirectory = mkdtempSync(join(tmpdir(), 'gurps-easy-db-'));
});

afterEach(() => {
  if (temporaryDirectory) {
    rmSync(temporaryDirectory, { recursive: true, force: true });
    temporaryDirectory = undefined;
  }
});

describe('SQLite и миграции', () => {
  it('создаёт папку и файл базы при первом подключении', () => {
    const databasePath = join(temporaryDirectory, 'data', 'gurps-easy.sqlite');
    const database = initializeDatabase({ databasePath });

    try {
      assert.equal(existsSync(databasePath), true);
      assert.equal(database.prepare('SELECT 1 AS connected').get().connected, 1);
    } finally {
      database.close();
    }
  });

  it('подключается к SQLite и выполняет начальную миграцию с версионированием', () => {
    const databasePath = join(temporaryDirectory, 'gurps-easy.sqlite');
    const database = initializeDatabase({ databasePath });

    try {
      const schemaVersion = database.prepare('PRAGMA user_version').get().user_version;
      const metadataTable = database.prepare(
        "SELECT name FROM sqlite_schema WHERE type = 'table' AND name = 'app_metadata'"
      ).get();

      assert.equal(schemaVersion, 2);
      assert.equal(metadataTable.name, 'app_metadata');
    } finally {
      database.close();
    }

    const reopenedDatabase = initializeDatabase({ databasePath });
    try {
      assert.equal(reopenedDatabase.prepare('PRAGMA user_version').get().user_version, 2);
    } finally {
      reopenedDatabase.close();
    }
  });

  it('включает внешние ключи для каждого нового подключения', () => {
    for (const databaseName of ['first.sqlite', 'second.sqlite']) {
      const database = initializeDatabase({
        databasePath: join(temporaryDirectory, databaseName)
      });
      try {
        assert.equal(database.prepare('PRAGMA foreign_keys').get().foreign_keys, 1);
      } finally {
        database.close();
      }
    }
  });

  it('foreign_key_check находит нарушение ссылочной целостности', () => {
    const database = initializeDatabase({
      databasePath: join(temporaryDirectory, 'foreign-key-check.sqlite')
    });
    try {
      database.exec(`
        PRAGMA foreign_keys = OFF;
        CREATE TABLE audit_parent (id INTEGER PRIMARY KEY);
        CREATE TABLE audit_child (
          parent_id INTEGER REFERENCES audit_parent(id)
        );
        INSERT INTO audit_child (parent_id) VALUES (42);
        PRAGMA foreign_keys = ON;
      `);

      assert.deepEqual(database.prepare('PRAGMA foreign_key_check').all().map((row) => ({ ...row })), [{
        table: 'audit_child',
        rowid: 1,
        parent: 'audit_parent',
        fkid: 0
      }]);
    } finally {
      database.close();
    }
  });

  it('integrity_check подтверждает целостность и не меняет данные', () => {
    const database = initializeDatabase({
      databasePath: join(temporaryDirectory, 'integrity.sqlite')
    });
    try {
      database.prepare('INSERT INTO app_metadata (key, value) VALUES (?, ?)')
        .run('audit', 'preserve this value');
      const before = {
        rows: database.prepare('SELECT key, value FROM app_metadata ORDER BY key').all(),
        version: database.prepare('PRAGMA user_version').get().user_version
      };

      assert.deepEqual(database.prepare('PRAGMA integrity_check').all().map((row) => ({ ...row })), [
        { integrity_check: 'ok' }
      ]);
      assert.deepEqual({
        rows: database.prepare('SELECT key, value FROM app_metadata ORDER BY key').all(),
        version: database.prepare('PRAGMA user_version').get().user_version
      }, before);
    } finally {
      database.close();
    }
  });

  it('при ошибке следующей миграции сохраняет прежние данные и версию схемы', () => {
    const databasePath = join(temporaryDirectory, 'preserved-data.sqlite');
    const initialDatabase = new DatabaseSync(databasePath);
    initialDatabase.exec(readFileSync(new URL('../server/migrations/001_initial.sql', import.meta.url), 'utf8'));
    initialDatabase.exec('PRAGMA user_version = 1');
    initialDatabase.prepare('INSERT INTO app_metadata (key, value) VALUES (?, ?)')
      .run('campaign-draft', 'keep me');
    initialDatabase.close();
    const originalVersion = 1;

    const migrationsDirectory = join(temporaryDirectory, 'later-migrations');
    mkdirSync(migrationsDirectory);
    writeFileSync(join(migrationsDirectory, '001_initial.sql'), 'SELECT 1;');
    writeFileSync(join(migrationsDirectory, '002_broken.sql'), `
      CREATE TABLE should_rollback (id INTEGER PRIMARY KEY);
      CREATE TABL invalid_statement (id INTEGER);
    `);

    assert.throws(
      () => initializeDatabase({ databasePath, migrationsDirectory }),
      /не удалось выполнить миграцию 002_broken\.sql/iu
    );

    const verificationDatabase = new DatabaseSync(databasePath);
    try {
      assert.equal(
        verificationDatabase.prepare('SELECT value FROM app_metadata WHERE key = ?')
          .get('campaign-draft').value,
        'keep me'
      );
      assert.equal(
        verificationDatabase.prepare('PRAGMA user_version').get().user_version,
        originalVersion
      );
      assert.equal(
        verificationDatabase.prepare(
          "SELECT count(*) AS count FROM sqlite_schema WHERE type = 'table' AND name = 'should_rollback'"
        ).get().count,
        0
      );
    } finally {
      verificationDatabase.close();
    }
  });

  it('сериализует одновременную инициализацию одной новой базы между процессами', async () => {
    const databasePath = join(temporaryDirectory, 'shared.sqlite');
    const children = [createLockChild(databasePath), createLockChild(databasePath)];

    try {
      const armedMessages = await Promise.all(children.map((child) => waitForChildMessage(child)));
      assert.deepEqual(armedMessages.map((message) => message.type), ['armed', 'armed']);

      const resultsPromise = Promise.all(children.map((child) => waitForChildMessage(child)));
      for (const child of children) child.send({ type: 'start' });
      const results = await resultsPromise;

      assert.equal(
        results.filter((message) => message.type === 'started').length,
        1,
        `Результаты параллельного запуска: ${JSON.stringify(results)}`
      );
      assert.equal(results.filter((message) => message.type === 'error').length, 1);
      assert.match(results.find((message) => message.type === 'error').message, /база SQLite уже используется/iu);

      const winnerIndex = results.findIndex((message) => message.type === 'started');
      await stopLockChild(children[winnerIndex]);

      const database = initializeDatabase({ databasePath, timeout: 250 });
      try {
        assert.equal(database.prepare('PRAGMA user_version').get().user_version, 2);
      } finally {
        database.close();
      }
    } finally {
      await Promise.allSettled(children.map(stopLockChild));
    }
  });

  it('удерживает эксклюзивную блокировку до закрытия соединения', async () => {
    const databasePath = join(temporaryDirectory, 'exclusive-lock.sqlite');
    const database = initializeDatabase({ databasePath, timeout: 250 });
    const child = createReadProbeChild(databasePath, 250);

    try {
      assert.equal((await waitForChildMessage(child)).type, 'armed');

      const blockedProbe = waitForChildMessage(child);
      child.send({ type: 'probe' });
      const blockedResult = await blockedProbe;
      assert.deepEqual(blockedResult, {
        type: 'probe-result',
        opened: true,
        outcome: 'blocked',
        code: 'ERR_SQLITE_ERROR',
        errcode: 5
      });

      database.close();

      const successfulProbe = waitForChildMessage(child);
      child.send({ type: 'probe' });
      assert.deepEqual(await successfulProbe, {
        type: 'probe-result',
        opened: true,
        outcome: 'readable',
        count: 0
      });
    } finally {
      if (database.isOpen) database.close();
      await stopLockChild(child);
    }
  });

  it('отклоняет каталог миграций с пропущенной версией', () => {
    const migrationsDirectory = join(temporaryDirectory, 'gapped-migrations');
    mkdirSync(migrationsDirectory);
    writeFileSync(join(migrationsDirectory, '001_initial.sql'), 'CREATE TABLE first_item (id INTEGER);');
    writeFileSync(join(migrationsDirectory, '003_later.sql'), 'CREATE TABLE third_item (id INTEGER);');

    assert.throws(
      () => initializeDatabase({
        databasePath: join(temporaryDirectory, 'gapped.sqlite'),
        migrationsDirectory
      }),
      /ожидалась версия 002, обнаружена 003/iu
    );
  });

  it('откатывает всю транзакцию и user_version при ошибке миграции', () => {
    const databasePath = join(temporaryDirectory, 'failed-migration.sqlite');
    const migrationsDirectory = join(temporaryDirectory, 'broken-migrations');
    mkdirSync(migrationsDirectory);
    writeFileSync(
      join(migrationsDirectory, '001_initial.sql'),
      'CREATE TABLE first_item (id INTEGER PRIMARY KEY);'
    );
    writeFileSync(join(migrationsDirectory, '002_broken.sql'), 'CREATE TABL broken_item (id INTEGER);');

    assert.throws(
      () => initializeDatabase({ databasePath, migrationsDirectory }),
      /не удалось выполнить миграцию 002_broken\.sql/iu
    );

    const database = new DatabaseSync(databasePath);
    try {
      assert.equal(database.prepare('PRAGMA user_version').get().user_version, 0);
      assert.equal(
        database.prepare("SELECT count(*) AS count FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").get().count,
        0
      );
    } finally {
      database.close();
    }
  });
});
