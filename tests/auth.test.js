import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { startServer } from '../server/index.js';
import { cookieIsSecure, getRequestProtocol } from '../server/auth/config.js';

let temporaryDirectory;
let application;
let baseUrl;

function cookiePair(response) {
  const setCookie = response.headers.get('set-cookie');
  assert.ok(setCookie, 'ответ должен установить cookie');
  return setCookie.split(';', 1)[0];
}

function cookieToken(cookie) {
  return cookie.slice(cookie.indexOf('=') + 1);
}

function postJson(path, payload, { origin = baseUrl, cookie, rawBody, contentType = 'application/json' } = {}) {
  const headers = { 'Content-Type': contentType };
  if (origin !== null) headers.Origin = origin;
  if (cookie) headers.Cookie = cookie;
  return fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers,
    body: rawBody ?? JSON.stringify(payload)
  });
}

async function register(username = 'Player', password = 'correct horse battery staple', extra = {}) {
  return postJson('/api/auth/register', { username, password, ...extra });
}

function getMe(cookie) {
  const headers = cookie ? { Cookie: cookie } : {};
  return fetch(`${baseUrl}/api/auth/me`, { headers });
}

function sha256(value) {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function withAuthEnvironment({ trustProxy, forceSecure }, run) {
  const previousTrustProxy = process.env.GURPS_TRUST_PROXY;
  const previousForceSecure = process.env.GURPS_COOKIE_SECURE;
  try {
    if (trustProxy === undefined) delete process.env.GURPS_TRUST_PROXY;
    else process.env.GURPS_TRUST_PROXY = trustProxy;
    if (forceSecure === undefined) delete process.env.GURPS_COOKIE_SECURE;
    else process.env.GURPS_COOKIE_SECURE = forceSecure;
    run();
  } finally {
    if (previousTrustProxy === undefined) delete process.env.GURPS_TRUST_PROXY;
    else process.env.GURPS_TRUST_PROXY = previousTrustProxy;
    if (previousForceSecure === undefined) delete process.env.GURPS_COOKIE_SECURE;
    else process.env.GURPS_COOKIE_SECURE = previousForceSecure;
  }
}

function protocolRequest({ encrypted = false, forwardedProtocol } = {}) {
  return {
    socket: { encrypted },
    headers: forwardedProtocol === undefined ? {} : { 'x-forwarded-proto': forwardedProtocol }
  };
}

beforeEach(async () => {
  temporaryDirectory = mkdtempSync(join(tmpdir(), 'gurps-easy-auth-'));
  application = await startServer({
    host: '127.0.0.1',
    port: 0,
    databasePath: join(temporaryDirectory, 'data', 'auth.sqlite')
  });
  baseUrl = `http://127.0.0.1:${application.port}`;
});

afterEach(async () => {
  if (application) {
    await new Promise((resolveClose) => application.server.close(resolveClose));
    if (application.database.isOpen) application.database.close();
    application = undefined;
  }
  if (temporaryDirectory) {
    rmSync(temporaryDirectory, { recursive: true, force: true });
    temporaryDirectory = undefined;
  }
});

describe('определение атрибута Secure', () => {
  it('для прямого HTTP не включает Secure', () => {
    withAuthEnvironment({}, () => {
      const request = protocolRequest();
      assert.equal(getRequestProtocol(request), 'http:');
      assert.equal(cookieIsSecure(request), false);
    });
  });

  it('для прямого HTTPS включает Secure', () => {
    withAuthEnvironment({}, () => {
      const request = protocolRequest({ encrypted: true });
      assert.equal(getRequestProtocol(request), 'https:');
      assert.equal(cookieIsSecure(request), true);
    });
  });

  it('за доверенным HTTP-прокси не включает Secure', () => {
    withAuthEnvironment({ trustProxy: 'true' }, () => {
      const request = protocolRequest({ forwardedProtocol: 'http' });
      assert.equal(getRequestProtocol(request), 'http:');
      assert.equal(cookieIsSecure(request), false);
    });
  });

  it('за доверенным HTTPS-прокси включает Secure', () => {
    withAuthEnvironment({ trustProxy: 'true' }, () => {
      const request = protocolRequest({ forwardedProtocol: 'https' });
      assert.equal(getRequestProtocol(request), 'https:');
      assert.equal(cookieIsSecure(request), true);
    });
  });

  it('игнорирует поддельный X-Forwarded-Proto без доверия к прокси', () => {
    withAuthEnvironment({}, () => {
      const request = protocolRequest({ forwardedProtocol: 'https' });
      assert.equal(getRequestProtocol(request), 'http:');
      assert.equal(cookieIsSecure(request), false);
    });
  });

  it('включает Secure принудительно по GURPS_COOKIE_SECURE', () => {
    withAuthEnvironment({ forceSecure: 'true' }, () => {
      const request = protocolRequest();
      assert.equal(getRequestProtocol(request), 'http:');
      assert.equal(cookieIsSecure(request), true);
    });
  });
});

describe('регистрация', () => {
  it('создаёт аккаунт, хеш пароля с уникальной солью и сессию в HttpOnly cookie', async () => {
    const password = 'correct horse battery staple';
    const response = await register('Player', password);
    assert.equal(response.status, 201);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const result = await response.json();
    assert.deepEqual(Object.keys(result.user).sort(), ['createdAt', 'id', 'username']);
    assert.equal(result.user.username, 'Player');
    assert.equal(JSON.stringify(result).includes(password), false);

    const cookie = cookiePair(response);
    assert.match(cookie, /^gurps_easy_session=[A-Za-z0-9_-]{43}$/u);
    const setCookie = response.headers.get('set-cookie');
    assert.match(setCookie, /HttpOnly/iu);
    assert.match(setCookie, /SameSite=Lax/iu);
    assert.match(setCookie, /Path=\//iu);
    assert.match(setCookie, /Max-Age=2592000/u);
    if (process.env.GURPS_COOKIE_SECURE === 'true') {
      assert.match(setCookie, /; Secure(?:;|$)/iu);
    } else {
      assert.doesNotMatch(setCookie, /; Secure(?:;|$)/iu);
    }

    const secondResponse = await register('Second Player', password);
    assert.equal(secondResponse.status, 201);
    const users = application.database.prepare(`
      SELECT username, username_normalized, password_hash FROM users ORDER BY id
    `).all();
    assert.equal(users.length, 2);
    assert.equal(users[0].username, 'Player');
    assert.equal(users[0].username_normalized, 'player');
    assert.notEqual(users[0].password_hash, password);
    assert.match(users[0].password_hash, /^scrypt\$32768\$8\$1\$/u);
    assert.equal(JSON.stringify(result).includes(users[0].password_hash), false);
    assert.equal(JSON.stringify(result).includes(cookieToken(cookie)), false);
    const saltOne = users[0].password_hash.split('$')[4];
    const saltTwo = users[1].password_hash.split('$')[4];
    assert.notEqual(saltOne, saltTwo);

    const storedTokenHash = application.database.prepare(`
      SELECT token_hash FROM user_sessions WHERE token_hash = ?
    `).get(sha256(cookieToken(cookie))).token_hash;
    assert.equal(storedTokenHash, sha256(cookieToken(cookie)));
    assert.notEqual(storedTokenHash, cookieToken(cookie));
    assert.equal(application.database.prepare('SELECT count(*) AS count FROM master_activations').get().count, 0);
    assert.equal(application.database.prepare('SELECT count(*) AS count FROM campaigns').get().count, 0);
  });

  it('отклоняет пустые поля, некорректный JSON и тело больше установленного предела', async () => {
    const emptyUsername = await register('   ', 'some password');
    assert.equal(emptyUsername.status, 400);
    const emptyPassword = await register('Player', '');
    assert.equal(emptyPassword.status, 400);
    const wrongTypes = await postJson('/api/auth/register', { username: 17, password: true });
    assert.equal(wrongTypes.status, 400);

    const malformed = await postJson('/api/auth/register', null, { rawBody: '{broken' });
    assert.equal(malformed.status, 400);
    assert.deepEqual(await malformed.json(), { error: 'Некорректный JSON.' });

    const oversized = await postJson('/api/auth/register', null, {
      rawBody: JSON.stringify({ username: 'Player', password: 'x'.repeat(20 * 1024) })
    });
    assert.equal(oversized.status, 413);
    assert.equal(application.database.prepare('SELECT count(*) AS count FROM users').get().count, 0);
  });

  it('считает логины с разным регистром одним аккаунтом', async () => {
    const first = await register('Player');
    assert.equal(first.status, 201);
    const duplicate = await register('player');
    assert.equal(duplicate.status, 409);
    assert.deepEqual(await duplicate.json(), { error: 'Это имя пользователя уже занято.' });
    assert.equal(application.database.prepare('SELECT count(*) AS count FROM users').get().count, 1);
    assert.equal(application.database.prepare('SELECT count(*) AS count FROM user_sessions').get().count, 1);
  });

  it('сериализует параллельную регистрацию одного логина без частичных аккаунтов', async () => {
    const responses = await Promise.all([
      register('ConcurrentPlayer', 'parallel password'),
      register('concurrentplayer', 'parallel password')
    ]);
    assert.deepEqual(responses.map((response) => response.status).sort(), [201, 409]);
    assert.equal(application.database.prepare('SELECT count(*) AS count FROM users').get().count, 1);
    assert.equal(application.database.prepare('SELECT count(*) AS count FROM user_sessions').get().count, 1);
    assert.deepEqual(application.database.prepare('PRAGMA foreign_key_check').all(), []);
    assert.equal(application.database.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
  });

  it('откатывает регистрацию, если создание сессии завершается ошибкой', async () => {
    application.database.exec(`
      CREATE TRIGGER reject_test_session
      BEFORE INSERT ON user_sessions
      BEGIN
        SELECT RAISE(ABORT, 'test session failure');
      END;
    `);

    const password = 'rollback secret password';
    const originalConsoleError = console.error;
    const logged = [];
    console.error = (...args) => logged.push(args);
    let response;
    try {
      response = await register('NoPartialAccount', password);
    } finally {
      console.error = originalConsoleError;
    }
    assert.equal(response.status, 500);
    const body = await response.text();
    assert.equal(body.includes(password), false);
    assert.equal(JSON.stringify(logged).includes(password), false);
    assert.equal(application.database.prepare('SELECT count(*) AS count FROM users').get().count, 0);
    assert.equal(application.database.prepare('SELECT count(*) AS count FROM user_sessions').get().count, 0);
    assert.deepEqual(application.database.prepare('PRAGMA foreign_key_check').all(), []);
    assert.equal(application.database.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
  });
});

describe('вход и сессии', () => {
  it('создаёт отдельные сессии при входе и возвращает одинаковую ошибку для неизвестного логина и пароля', async () => {
    const password = 'login secret password';
    const registered = await register('Player', password);
    const registrationCookie = cookiePair(registered);

    const firstLogin = await postJson('/api/auth/login', { username: 'PLAYER', password });
    assert.equal(firstLogin.status, 200);
    const firstCookie = cookiePair(firstLogin);
    const loginResult = await firstLogin.json();
    assert.deepEqual(Object.keys(loginResult.user).sort(), ['createdAt', 'id', 'username']);
    assert.equal(JSON.stringify(loginResult).includes(cookieToken(firstCookie)), false);
    const storedPasswordHash = application.database.prepare('SELECT password_hash FROM users')
      .get().password_hash;
    assert.equal(JSON.stringify(loginResult).includes(storedPasswordHash), false);
    const secondLogin = await postJson('/api/auth/login', { username: 'player', password });
    assert.equal(secondLogin.status, 200);
    const secondCookie = cookiePair(secondLogin);
    assert.notEqual(cookieToken(registrationCookie), cookieToken(firstCookie));
    assert.notEqual(cookieToken(firstCookie), cookieToken(secondCookie));
    assert.equal(application.database.prepare('SELECT count(*) AS count FROM user_sessions').get().count, 3);

    for (const cookie of [registrationCookie, firstCookie, secondCookie]) {
      const me = await getMe(cookie);
      assert.equal(me.status, 200);
      assert.deepEqual(Object.keys((await me.json()).user).sort(), ['createdAt', 'id', 'username']);
    }

    const wrongPassword = await postJson('/api/auth/login', {
      username: 'Player',
      password: 'not the password'
    });
    const unknownUser = await postJson('/api/auth/login', {
      username: 'unknown-player',
      password: 'not the password'
    });
    assert.equal(wrongPassword.status, 401);
    assert.equal(unknownUser.status, 401);
    const wrongPasswordBody = await wrongPassword.text();
    assert.deepEqual(JSON.parse(wrongPasswordBody), await unknownUser.json());
    assert.equal(wrongPasswordBody.includes('not the password'), false);
    assert.equal(wrongPasswordBody.includes(storedPasswordHash), false);
    assert.equal(wrongPassword.headers.get('set-cookie'), null);
  });

  it('проверяет cookie, срок действия, отзыв и удаление пользователя', async () => {
    const registered = await register('Player', 'session secret password');
    const validCookie = cookiePair(registered);
    assert.equal((await getMe(validCookie)).status, 200);
    assert.equal((await getMe()).status, 401);

    const unknownToken = randomBytes(32).toString('base64url');
    assert.equal((await getMe(`gurps_easy_session=${unknownToken}`)).status, 401);

    const userId = application.database.prepare('SELECT id FROM users WHERE username = ?')
      .get('Player').id;
    const createdAt = new Date(Date.now() - 60_000).toISOString();
    const expiredToken = randomBytes(32).toString('base64url');
    const revokedToken = randomBytes(32).toString('base64url');
    application.database.prepare(`
      INSERT INTO user_sessions (user_id, token_hash, created_at, expires_at, revoked_at)
      VALUES (?, ?, ?, ?, NULL)
    `).run(userId, sha256(expiredToken), createdAt, new Date(Date.now() - 1).toISOString());
    application.database.prepare(`
      INSERT INTO user_sessions (user_id, token_hash, created_at, expires_at, revoked_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(userId, sha256(revokedToken), createdAt, new Date(Date.now() + 60_000).toISOString(), new Date().toISOString());
    assert.equal((await getMe(`gurps_easy_session=${expiredToken}`)).status, 401);
    assert.equal((await getMe(`gurps_easy_session=${revokedToken}`)).status, 401);

    application.database.prepare('DELETE FROM users WHERE id = ?').run(userId);
    assert.equal((await getMe(validCookie)).status, 401);
    assert.equal(application.database.prepare('SELECT count(*) AS count FROM user_sessions').get().count, 0);
    assert.deepEqual(application.database.prepare('PRAGMA foreign_key_check').all(), []);
  });

  it('завершает только текущую сессию и удаляет cookie браузера', async () => {
    const registered = await register('Player', 'logout secret password');
    const firstCookie = cookiePair(registered);
    const secondLogin = await postJson('/api/auth/login', {
      username: 'Player',
      password: 'logout secret password'
    });
    const secondCookie = cookiePair(secondLogin);

    const logout = await postJson('/api/auth/logout', {}, { cookie: firstCookie });
    assert.equal(logout.status, 204);
    assert.equal(await logout.text(), '');
    const loginCookie = secondLogin.headers.get('set-cookie');
    const clearedCookie = logout.headers.get('set-cookie');
    assert.match(logout.headers.get('set-cookie'), /HttpOnly/iu);
    assert.match(logout.headers.get('set-cookie'), /SameSite=Lax/iu);
    assert.match(logout.headers.get('set-cookie'), /Path=\//iu);
    assert.match(logout.headers.get('set-cookie'), /Max-Age=0/iu);
    assert.equal(/; Secure(?:;|$)/iu.test(clearedCookie), /; Secure(?:;|$)/iu.test(loginCookie));
    assert.equal((await getMe(firstCookie)).status, 401);
    assert.equal((await getMe(secondCookie)).status, 200);
    assert.equal(application.database.prepare(`
      SELECT count(*) AS count FROM user_sessions WHERE revoked_at IS NOT NULL
    `).get().count, 1);
    const storedHashes = application.database.prepare('SELECT token_hash FROM user_sessions').all()
      .map((row) => row.token_hash);
    assert.equal(storedHashes.includes(cookieToken(firstCookie)), false);
    assert.equal(storedHashes.includes(cookieToken(secondCookie)), false);
  });

  it('сохраняет Secure и остальные атрибуты cookie при logout', async () => {
    const previousForceSecure = process.env.GURPS_COOKIE_SECURE;
    process.env.GURPS_COOKIE_SECURE = 'true';
    try {
      const registered = await register('SecureCookieUser', 'secure cookie test password');
      assert.equal(registered.status, 201);
      const registeredHeader = registered.headers.get('set-cookie');
      assert.match(registeredHeader, /; Secure(?:;|$)/iu);

      const logout = await postJson('/api/auth/logout', {}, { cookie: cookiePair(registered) });
      assert.equal(logout.status, 204);
      const clearedHeader = logout.headers.get('set-cookie');
      for (const attribute of ['Path=/', 'HttpOnly', 'SameSite=Lax', 'Secure']) {
        assert.ok(registeredHeader.includes(attribute));
        assert.ok(clearedHeader.includes(attribute));
      }
      assert.match(clearedHeader, /Max-Age=0/iu);
    } finally {
      if (previousForceSecure === undefined) delete process.env.GURPS_COOKIE_SECURE;
      else process.env.GURPS_COOKIE_SECURE = previousForceSecure;
    }
  });
});

describe('безопасность авторизации', () => {
  it('игнорирует переданные клиентом user_id и role и не раскрывает секреты в ошибках', async () => {
    const password = 'secret-not-for-response';
    const response = await register('Unprivileged', password, {
      user_id: 999_999,
      role: 'master',
      isMaster: true
    });
    assert.equal(response.status, 201);
    const body = await response.text();
    assert.equal(body.includes(password), false);
    assert.equal(body.includes('999999'), false);
    assert.equal(body.includes('master'), false);
    assert.equal(application.database.prepare('SELECT count(*) AS count FROM master_activations').get().count, 0);
    assert.equal(application.database.prepare('SELECT count(*) AS count FROM campaigns').get().count, 0);

    const fakeToken = randomBytes(32).toString('base64url');
    const invalidSession = await getMe(`gurps_easy_session=${fakeToken}`);
    const error = await invalidSession.text();
    assert.equal(error.includes(fakeToken), false);
    assert.equal(error.includes(password), false);
  });

  it('принимает same-origin запрос локального приложения и отклоняет чужой или без Origin', async () => {
    const allowed = await register('LocalOrigin');
    assert.equal(allowed.status, 201);
    const cookie = cookiePair(allowed);

    const foreign = await postJson('/api/auth/register', {
      username: 'ForeignOrigin',
      password: 'origin secret'
    }, { origin: 'http://attacker.example' });
    assert.equal(foreign.status, 403);

    const noOrigin = await postJson('/api/auth/register', {
      username: 'NoOrigin',
      password: 'origin secret'
    }, { origin: null });
    assert.equal(noOrigin.status, 403);
    const noOriginLogout = await postJson('/api/auth/logout', {}, {
      origin: null,
      cookie
    });
    assert.equal(noOriginLogout.status, 403);
    assert.equal((await getMe(cookie)).status, 200);
    assert.equal(application.database.prepare('SELECT count(*) AS count FROM users').get().count, 1);
  });
});
