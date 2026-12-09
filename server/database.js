import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const projectRoot = fileURLToPath(new URL('../', import.meta.url));

export const DEFAULT_DATABASE_PATH = fileURLToPath(
  new URL('../data/gurps-easy.sqlite', import.meta.url)
);
export const DEFAULT_MIGRATIONS_DIRECTORY = fileURLToPath(
  new URL('./migrations/', import.meta.url)
);

export function getConfiguredDatabasePath() {
  const configuredPath = process.env.GURPS_DATABASE_PATH?.trim();
  return configuredPath ? resolve(projectRoot, configuredPath) : DEFAULT_DATABASE_PATH;
}

const MIGRATION_FILENAME = /^(\d{3,})_([a-z0-9_-]+)\.sql$/iu;

function readMigrations(migrationsDirectory) {
  const migrations = readdirSync(migrationsDirectory, { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => {
      const match = MIGRATION_FILENAME.exec(entry.name);
      if (!match) return null;

      const version = Number(match[1]);
      if (!Number.isSafeInteger(version)) {
        throw new Error(`Номер миграции вне допустимого диапазона: ${entry.name}`);
      }

      return {
        version,
        name: entry.name,
        sql: readFileSync(`${migrationsDirectory}/${entry.name}`, 'utf8')
      };
    })
    .filter(Boolean)
    .sort((left, right) => left.version - right.version);

  for (let index = 0; index < migrations.length; index += 1) {
    const expectedVersion = index + 1;
    const migration = migrations[index];

    if (index > 0 && migrations[index - 1].version === migration.version) {
      throw new Error(`Повторяется версия миграции ${migration.version}.`);
    }

    if (migration.version !== expectedVersion) {
      const expectedLabel = String(expectedVersion).padStart(3, '0');
      const foundLabel = String(migration.version).padStart(3, '0');
      throw new Error(
        `Нарушена последовательность миграций: ожидалась версия ${expectedLabel}, обнаружена ${foundLabel}.`
      );
    }
  }

  if (migrations.length === 0) {
    throw new Error(`В каталоге миграций нет SQL-файлов: ${migrationsDirectory}`);
  }

  return migrations;
}

function applyMigrations(database, migrations) {
  database.exec('BEGIN IMMEDIATE');

  try {
    // Acquire the transaction lock before requesting a connection-lifetime lock.
    // This lets concurrent first-start connections serialize at BEGIN IMMEDIATE.
    database.exec('PRAGMA main.locking_mode = EXCLUSIVE');
    let currentVersion = database.prepare('PRAGMA user_version').get().user_version;
    const latestAvailableVersion = migrations.at(-1).version;

    if (currentVersion > latestAvailableVersion) {
      throw new Error(
        `Версия базы данных ${currentVersion} новее доступных миграций (${latestAvailableVersion}).`
      );
    }

    for (const migration of migrations) {
      if (migration.version <= currentVersion) continue;

      try {
        database.exec(migration.sql);
      } catch (error) {
        throw new Error(`Не удалось выполнить миграцию ${migration.name}.`, { cause: error });
      }
      database.exec(`PRAGMA user_version = ${migration.version}`);
      currentVersion = migration.version;
    }

    database.exec('COMMIT');
    return currentVersion;
  } catch (error) {
    if (database.isTransaction) {
      try {
        database.exec('ROLLBACK');
      } catch {
        // Preserve the migration error if rollback itself fails.
      }
    }
    throw error;
  }
}

export function initializeDatabase({
  databasePath = DEFAULT_DATABASE_PATH,
  migrationsDirectory = DEFAULT_MIGRATIONS_DIRECTORY,
  timeout = 5000
} = {}) {
  if (!Number.isFinite(timeout) || timeout < 0) {
    throw new RangeError('Таймаут SQLite должен быть неотрицательным числом.');
  }

  const migrations = readMigrations(migrationsDirectory);
  mkdirSync(dirname(databasePath), { recursive: true });

  const database = new DatabaseSync(databasePath, { timeout });
  try {
    database.exec('PRAGMA foreign_keys = ON');
    applyMigrations(database, migrations);
    return database;
  } catch (error) {
    if (database.isTransaction) {
      try {
        database.exec('ROLLBACK');
      } catch {
        // Preserve the initialization error.
      }
    }
    try {
      database.close();
    } catch {
      // Preserve the initialization error.
    }

    if (isDatabaseLockError(error)) {
      throw new Error(
        'База SQLite уже используется другим экземпляром GURPS Easy или заблокирована другим процессом. Закройте приложение, использующее эту базу, и повторите запуск.',
        { cause: error }
      );
    }
    throw error;
  }
}

function isDatabaseLockError(error) {
  for (let current = error; current; current = current.cause) {
    if (typeof current.errcode === 'number' && (current.errcode & 0xff) === 5) {
      return true;
    }
    if (/database (?:is )?(?:locked|busy)/iu.test(current.message ?? '')) {
      return true;
    }
  }
  return false;
}
