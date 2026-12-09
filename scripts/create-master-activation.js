import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getConfiguredDatabasePath, initializeDatabase } from '../server/database.js';
import { generateAvailableShortCode } from '../server/short-codes.js';

export function createMasterActivation(databasePath = getConfiguredDatabasePath()) {
  const database = initializeDatabase({ databasePath });
  try {
    let code;
    database.exec('BEGIN IMMEDIATE');
    try {
      const generated = generateAvailableShortCode((hash) => Boolean(
        database.prepare('SELECT 1 AS used FROM master_activations WHERE code_hash = ?').get(hash)
      ));
      code = generated.code;
      database.prepare(`
        INSERT INTO master_activations (code_hash, created_at)
        VALUES (?, ?)
      `).run(generated.hash, new Date().toISOString());
      database.exec('COMMIT');
    } catch (error) {
      if (database.isTransaction) {
        try {
          database.exec('ROLLBACK');
        } catch {
          // Keep the original creation error.
        }
      }
      throw error;
    }
    return code;
  } finally {
    if (database.isOpen) database.close();
  }
}

function main() {
  try {
    const code = createMasterActivation();
    console.log('Код активации мастера создан. Сохраните его сейчас — повторно посмотреть код будет невозможно:');
    console.log(code);
  } catch (error) {
    if (/база SQLite уже используется/iu.test(error?.message ?? '')) {
      console.error('Перед созданием активации остановите GURPS Easy: база занята работающим сервером.');
    } else {
      console.error('Не удалось создать код активации мастера. Проверьте конфигурацию базы данных.');
    }
    process.exitCode = 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
