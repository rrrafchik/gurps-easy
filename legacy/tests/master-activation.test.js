import assert from 'node:assert/strict';
import { createHash, randomInt } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { getConfiguredDatabasePath, initializeDatabase } from '../server/database.js';
import { startServer } from '../server/index.js';
import { codeAttemptLimiter } from '../server/auth/code-attempt-limiter.js';

const NOW = '2026-01-01T00:00:00.000Z';
const CLI_PATH = fileURLToPath(new URL('../scripts/create-master-activation.js', import.meta.url));
let temporaryDirectory;
let databasePath;
let application;
let baseUrl;

async function openApplication() {
  application = await startServer({ host: '127.0.0.1', port: 0, databasePath });
  baseUrl = `http://127.0.0.1:${application.port}`;
}

async function closeApplication() {
  if (!application) return;
  await new Promise((resolveClose) => application.server.close(resolveClose));
  if (application.database.isOpen) application.database.close();
  application = undefined;
}

async function request(path, { method = 'GET', cookie, payload, origin = baseUrl } = {}) {
  const headers = {};
  if (cookie) headers.Cookie = cookie;
  if (origin !== null) headers.Origin = origin;
  const options = { method, headers };
  if (payload !== undefined) {
    headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(payload);
  }
  return fetch(`${baseUrl}${path}`, options);
}

async function registerUser(username) {
  const response = await request('/api/auth/register', {
    method: 'POST', payload: { username, password: 'activation-test-password' }
  });
  assert.equal(response.status, 201);
  const body = await response.json();
  return { id: body.user.id, cookie: response.headers.get('set-cookie').split(';', 1)[0] };
}

function rawCode() {
  return String(randomInt(0, 10_000)).padStart(4, '0');
}

function hashCode(code) {
  return createHash('sha256').update(code, 'utf8').digest('hex');
}

function insertCode(code, { redeemedBy = null, redeemedAt = null, revokedAt = null } = {}) {
  const result = application.database.prepare(`
    INSERT INTO master_activations (
      code_hash, redeemed_by_user_id, created_at, redeemed_at, revoked_at
    ) VALUES (?, ?, ?, ?, ?)
  `).run(hashCode(code), redeemedBy, NOW, redeemedAt, revokedAt);
  return Number(result.lastInsertRowid);
}

async function redeem(cookie, code, { origin = baseUrl, ...extraFields } = {}) {
  return request('/api/master-activation/redeem', {
    method: 'POST', cookie, origin, payload: { code, ...extraFields }
  });
}

function dbActivationCount() {
  return application.database.prepare('SELECT COUNT(*) AS count FROM master_activations').get().count;
}

beforeEach(async () => {
  codeAttemptLimiter.reset();
  temporaryDirectory = mkdtempSync(join(tmpdir(), 'gurps-easy-activation-'));
  databasePath = join(temporaryDirectory, 'data', 'activation.sqlite');
  await openApplication();
});

afterEach(async () => {
  await closeApplication();
  if (temporaryDirectory) {
    rmSync(temporaryDirectory, { recursive: true, force: true });
    temporaryDirectory = undefined;
  }
});

describe('активация мастера', () => {
  it('требует действующую сессию', async () => {
    const code = rawCode();
    insertCode(code);
    const response = await redeem(null, code);
    assert.equal(response.status, 401);
    assert.equal((await response.json()).code, 'authentication_required');
    assert.equal(application.database.prepare('SELECT redeemed_at FROM master_activations').get().redeemed_at, null);
  });

  it('погашает действующий код, хранит только хеш и сразу разрешает создание кампаний', async () => {
    const user = await registerUser('activation-master');
    const code = rawCode();
    insertCode(code);
    const response = await redeem(user.cookie, code);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { active: true });

    const stored = application.database.prepare(`
      SELECT code_hash, redeemed_by_user_id, redeemed_at FROM master_activations
    `).get();
    assert.equal(stored.code_hash, hashCode(code));
    assert.ok(stored.code_hash !== code);
    assert.equal(Number(stored.redeemed_by_user_id), user.id);
    assert.ok(stored.redeemed_at);

    const campaigns = await request('/api/campaigns', { cookie: user.cookie });
    assert.equal((await campaigns.json()).canCreate, true);
    const created = await request('/api/campaigns', {
      method: 'POST', cookie: user.cookie, payload: { name: 'Первая кампания' }
    });
    assert.equal(created.status, 201);
    const otherUser = await registerUser('activation-reuse-check');
    const reused = await redeem(otherUser.cookie, code);
    assert.equal(reused.status, 400);
    assert.equal((await reused.json()).code, 'invalid_activation_code');
  });

  it('одинаково отклоняет неверный, использованный и отозванный коды', async () => {
    const user = await registerUser('invalid-code-user');
    const otherUser = await registerUser('used-code-owner');
    const invalid = rawCode();
    const used = rawCode();
    const revoked = rawCode();
    insertCode(used, { redeemedBy: otherUser.id, redeemedAt: NOW });
    insertCode(revoked, { revokedAt: NOW });

    const results = await Promise.all([
      redeem(user.cookie, invalid), redeem(user.cookie, used), redeem(user.cookie, revoked)
    ]);
    const bodies = await Promise.all(results.map((result) => result.json()));
    assert.deepEqual(results.map((result) => result.status), [400, 400, 400]);
    assert.deepEqual(bodies, [bodies[0], bodies[0], bodies[0]]);
    assert.equal(bodies[0].code, 'invalid_activation_code');
  });

  it('не выдаёт пользователю вторую действующую активацию', async () => {
    const user = await registerUser('already-master');
    const currentCode = rawCode();
    const newCode = rawCode();
    insertCode(currentCode, { redeemedBy: user.id, redeemedAt: NOW });
    insertCode(newCode);

    const response = await redeem(user.cookie, newCode);
    assert.equal(response.status, 409);
    assert.equal((await response.json()).code, 'master_activation_already_active');
    assert.equal(application.database.prepare(`
      SELECT redeemed_at FROM master_activations WHERE code_hash = ?
    `).get(hashCode(newCode)).redeemed_at, null);
  });

  it('при двух одновременных запросах погашает код только один раз', async () => {
    const first = await registerUser('concurrent-master-one');
    const second = await registerUser('concurrent-master-two');
    const code = rawCode();
    insertCode(code);
    const responses = await Promise.all([redeem(first.cookie, code), redeem(second.cookie, code)]);
    assert.deepEqual(responses.map((response) => response.status).sort(), [200, 400]);
    assert.equal(application.database.prepare(`
      SELECT COUNT(*) AS count FROM master_activations
      WHERE code_hash = ? AND redeemed_at IS NOT NULL
    `).get(hashCode(code)).count, 1);
  });

  it('не принимает user_id из тела и не погашает код при подмене', async () => {
    const user = await registerUser('spoofing-user');
    const code = rawCode();
    insertCode(code);
    const response = await redeem(user.cookie, code, { user_id: 9999 });
    assert.equal(response.status, 400);
    assert.equal((await response.json()).code, 'invalid_request');
    assert.equal(application.database.prepare('SELECT redeemed_at FROM master_activations').get().redeemed_at, null);
  });

  it('отклоняет запрос без same-origin', async () => {
    const user = await registerUser('origin-check-user');
    const code = rawCode();
    insertCode(code);
    const response = await redeem(user.cookie, code, { origin: null });
    assert.equal(response.status, 403);
    assert.equal((await response.json()).code, 'same_origin_required');
    assert.equal(application.database.prepare('SELECT redeemed_at FROM master_activations').get().redeemed_at, null);
  });

  it('сохраняет право после закрытия и повторного открытия базы', async () => {
    const user = await registerUser('persistent-activation-user');
    const code = rawCode();
    insertCode(code);
    assert.equal((await redeem(user.cookie, code)).status, 200);
    await closeApplication();
    await openApplication();

    const list = await request('/api/campaigns', { cookie: user.cookie });
    assert.equal((await list.json()).canCreate, true);
    assert.equal(application.database.prepare(`
      SELECT redeemed_by_user_id, redeemed_at FROM master_activations WHERE code_hash = ?
    `).get(hashCode(code)).redeemed_by_user_id, user.id);
  });

  it('не раскрывает SQLite-ошибку клиенту', async () => {
    const user = await registerUser('sqlite-error-user');
    const code = rawCode();
    application.database.exec('DROP TABLE master_activations');
    const originalError = console.error;
    console.error = () => {};
    let response;
    try {
      response = await redeem(user.cookie, code);
    } finally {
      console.error = originalError;
    }
    assert.equal(response.status, 500);
    const body = await response.json();
    assert.equal(body.code, 'internal_error');
    assert.equal(JSON.stringify(body).includes('no such table'), false);
    assert.equal(JSON.stringify(body).includes(code), false);
  });

  it('создаёт CLI-код с временной БД и сообщает об остановке сервера при блокировке', () => {
    const cliDatabasePath = join(temporaryDirectory, 'cli', 'master-codes.sqlite');
    const env = { ...process.env, GURPS_DATABASE_PATH: cliDatabasePath };
    const stdout = execFileSync(process.execPath, [CLI_PATH], { encoding: 'utf8', env });
    const match = stdout.match(/\n(\d{4})\s*$/u);
    assert.ok(match, 'CLI должен напечатать четырёхзначный цифровой код');
    const code = match[1];
    assert.equal(stdout.split(code).length - 1, 1);

    const database = initializeDatabase({ databasePath: cliDatabasePath });
    try {
      const row = database.prepare('SELECT code_hash FROM master_activations').get();
      assert.equal(database.prepare('SELECT COUNT(*) AS count FROM master_activations').get().count, 1);
      assert.equal(row.code_hash, hashCode(code));
      assert.ok(row.code_hash !== code);
      assert.equal(database.prepare('SELECT COUNT(*) AS count FROM users').get().count, 0);
    } finally {
      database.close();
    }

    const previousDatabasePath = process.env.GURPS_DATABASE_PATH;
    process.env.GURPS_DATABASE_PATH = cliDatabasePath;
    try {
      assert.equal(getConfiguredDatabasePath(), cliDatabasePath);
    } finally {
      if (previousDatabasePath === undefined) delete process.env.GURPS_DATABASE_PATH;
      else process.env.GURPS_DATABASE_PATH = previousDatabasePath;
    }

    let lockError;
    const lockEnv = { ...process.env, GURPS_DATABASE_PATH: databasePath };
    delete lockEnv.NODE_TEST_CONTEXT;
    try {
      execFileSync(process.execPath, [CLI_PATH], {
        encoding: 'utf8', env: lockEnv, timeout: 10_000
      });
    } catch (error) {
      lockError = error;
    }
    assert.ok(lockError, 'CLI не должен менять базу, пока её удерживает сервер');
    assert.match(lockError.stderr, /остановите GURPS Easy/iu);
    assert.equal(lockError.stdout.includes('Код активации мастера создан'), false);
    assert.equal(dbActivationCount(), 0);
  });

  it('CLI откатывает создание, если INSERT завершается ошибкой', () => {
    const cliDatabasePath = join(temporaryDirectory, 'cli-failure', 'master-codes.sqlite');
    const database = initializeDatabase({ databasePath: cliDatabasePath });
    database.exec(`
      CREATE TRIGGER test_reject_master_activation
      BEFORE INSERT ON master_activations
      BEGIN SELECT RAISE(ABORT, 'test rejection'); END
    `);
    database.close();

    let creationError;
    try {
      execFileSync(process.execPath, [CLI_PATH], {
        encoding: 'utf8',
        env: { ...process.env, GURPS_DATABASE_PATH: cliDatabasePath }
      });
    } catch (error) {
      creationError = error;
    }
    assert.ok(creationError);
    assert.equal(creationError.stdout.includes('Код активации мастера создан'), false);

    const reopened = initializeDatabase({ databasePath: cliDatabasePath });
    try {
      assert.equal(reopened.prepare('SELECT COUNT(*) AS count FROM master_activations').get().count, 0);
      assert.equal(reopened.isTransaction, false);
    } finally {
      reopened.close();
    }
  });

  it('не предоставляет API для создания кода по HTTP', async () => {
    const user = await registerUser('no-public-issuer-user');
    const response = await request('/api/master-activation/create', { cookie: user.cookie });
    assert.equal(response.status, 404);
  });

  it('отклоняет старые 43-символьные коды без погашения записи', async () => {
    const user = await registerUser('legacy-code-user');
    insertCode('0042');
    const response = await redeem(user.cookie, 'A'.repeat(43));
    assert.equal(response.status, 400);
    assert.equal((await response.json()).code, 'invalid_activation_code');
    assert.equal(application.database.prepare('SELECT redeemed_at FROM master_activations').get().redeemed_at, null);
  });

  it('ограничивает перебор кодов на клиенте одинаковым ответом об ошибке', async () => {
    const user = await registerUser('rate-limited-user');
    const results = [];
    for (let attempt = 0; attempt < 9; attempt += 1) {
      const response = await redeem(user.cookie, '9999');
      results.push({ status: response.status, body: await response.json() });
    }
    assert.equal(results.slice(0, 8).every((result) => result.status === 400), true);
    assert.deepEqual(results[8], results[0]);
  });
});
