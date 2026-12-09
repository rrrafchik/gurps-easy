import { normalizeUsername, hashPassword, verifyPassword } from './passwords.js';
import {
  MAX_JSON_BODY_BYTES,
  SESSION_COOKIE_NAME,
  cookieIsSecure
} from './config.js';
import { getSessionToken, getSessionUser, isSameOriginRequest } from './request-context.js';
import {
  createSessionToken,
  insertSession,
  revokeSession
} from './sessions.js';

class AuthRequestError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.statusCode = statusCode;
  }
}

const AUTH_ROUTES = new Map([
  ['/api/auth/register', 'POST'],
  ['/api/auth/login', 'POST'],
  ['/api/auth/me', 'GET'],
  ['/api/auth/logout', 'POST']
]);

function sendJson(response, statusCode, body, headers = {}) {
  response.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...headers
  });
  response.end(JSON.stringify(body));
}

function sendError(response, statusCode, message, headers = {}) {
  sendJson(response, statusCode, { error: message }, headers);
}

function sendEmpty(response, statusCode, headers = {}) {
  response.writeHead(statusCode, {
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...headers
  });
  response.end();
}

async function readJsonBody(request) {
  const contentType = request.headers['content-type'] ?? '';
  if (!/^application\/json(?:\s*;|$)/iu.test(contentType)) {
    throw new AuthRequestError(415, 'Ожидается JSON-запрос.');
  }

  const chunks = [];
  let bodySize = 0;
  let exceededLimit = false;

  for await (const chunk of request) {
    bodySize += chunk.length;
    if (bodySize > MAX_JSON_BODY_BYTES) {
      exceededLimit = true;
      chunks.length = 0;
      continue;
    }
    if (!exceededLimit) chunks.push(chunk);
  }

  if (exceededLimit) {
    throw new AuthRequestError(413, 'Размер запроса превышает допустимый предел.');
  }
  if (bodySize === 0) {
    throw new AuthRequestError(400, 'Тело запроса обязательно.');
  }

  let body;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new AuthRequestError(400, 'Некорректный JSON.');
  }

  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new AuthRequestError(400, 'Ожидается JSON-объект.');
  }
  return body;
}

function getCookieAttributes(request) {
  const attributes = [
    `Path=/`,
    'HttpOnly',
    'SameSite=Lax'
  ];
  if (cookieIsSecure(request)) attributes.push('Secure');
  return attributes;
}

function createSessionCookie(request, token, expiresAt) {
  const remainingSeconds = Math.max(0, Math.ceil((Date.parse(expiresAt) - Date.now()) / 1000));
  return [
    `${SESSION_COOKIE_NAME}=${token}`,
    ...getCookieAttributes(request),
    `Max-Age=${remainingSeconds}`,
    `Expires=${new Date(expiresAt).toUTCString()}`
  ].join('; ');
}

function clearSessionCookie(request) {
  return [
    `${SESSION_COOKIE_NAME}=`,
    ...getCookieAttributes(request),
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT'
  ].join('; ');
}

function validateCredentials(body) {
  const username = normalizeUsername(body.username);
  if (!username) {
    throw new AuthRequestError(400, 'Имя пользователя обязательно.');
  }
  if (typeof body.password !== 'string' || body.password.length === 0) {
    throw new AuthRequestError(400, 'Пароль обязателен.');
  }
  return { ...username, password: body.password };
}

function rollbackIfNeeded(database) {
  if (!database.isTransaction) return;
  try {
    database.exec('ROLLBACK');
  } catch {
    // Keep the original error.
  }
}

function publicUser(row) {
  return {
    id: row.id,
    username: row.username,
    createdAt: row.created_at
  };
}

async function register(database, credentials) {
  const passwordHash = await hashPassword(credentials.password);
  const token = createSessionToken();
  const now = Date.now();
  database.exec('BEGIN IMMEDIATE');

  try {
    const createdAt = new Date(now).toISOString();
    const result = database.prepare(`
      INSERT INTO users (username, username_normalized, password_hash, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(credentials.displayName, credentials.normalizedName, passwordHash, createdAt, createdAt);
    const userId = Number(result.lastInsertRowid);
    const session = insertSession(database, userId, token, now);
    database.exec('COMMIT');
    return {
      user: { id: userId, username: credentials.displayName, createdAt },
      token,
      expiresAt: session.expiresAt
    };
  } catch (error) {
    rollbackIfNeeded(database);
    if (/UNIQUE constraint failed: users\.username_normalized/iu.test(error.message ?? '')) {
      throw new AuthRequestError(409, 'Это имя пользователя уже занято.');
    }
    throw error;
  }
}

async function login(database, credentials) {
  const user = database.prepare(`
    SELECT id, username, username_normalized, password_hash, created_at
    FROM users WHERE username_normalized = ?
  `).get(credentials.normalizedName) ?? null;
  const verified = await verifyPassword(credentials.password, user?.password_hash ?? null);
  if (!user || !verified) {
    throw new AuthRequestError(401, 'Неверное имя пользователя или пароль.');
  }

  const token = createSessionToken();
  const now = Date.now();
  database.exec('BEGIN IMMEDIATE');
  try {
    const currentUser = database.prepare(`
      SELECT id, username, password_hash, created_at FROM users WHERE id = ?
    `).get(user.id);
    if (!currentUser || currentUser.password_hash !== user.password_hash) {
      database.exec('ROLLBACK');
      throw new AuthRequestError(401, 'Неверное имя пользователя или пароль.');
    }

    const session = insertSession(database, Number(currentUser.id), token, now);
    database.exec('COMMIT');
    return {
      user: publicUser(currentUser),
      token,
      expiresAt: session.expiresAt
    };
  } catch (error) {
    rollbackIfNeeded(database);
    throw error;
  }
}

export async function handleAuthRequest(request, response, { database } = {}) {
  let pathname;
  try {
    pathname = new URL(request.url, 'http://localhost').pathname;
  } catch {
    sendError(response, 400, 'Некорректный URL запроса.');
    return true;
  }

  const expectedMethod = AUTH_ROUTES.get(pathname);
  if (!expectedMethod) return false;
  if (request.method !== expectedMethod) {
    sendEmpty(response, 405, { Allow: expectedMethod });
    return true;
  }

  try {
    if (request.method === 'POST' && !isSameOriginRequest(request)) {
      throw new AuthRequestError(403, 'Запрос должен быть отправлен с того же источника.');
    }

    if (pathname === '/api/auth/register') {
      const credentials = validateCredentials(await readJsonBody(request));
      const created = await register(database, credentials);
      sendJson(response, 201, { user: created.user }, {
        'Set-Cookie': createSessionCookie(request, created.token, created.expiresAt)
      });
      return true;
    }

    if (pathname === '/api/auth/login') {
      const credentials = validateCredentials(await readJsonBody(request));
      const authenticated = await login(database, credentials);
      sendJson(response, 200, { user: authenticated.user }, {
        'Set-Cookie': createSessionCookie(request, authenticated.token, authenticated.expiresAt)
      });
      return true;
    }

    if (pathname === '/api/auth/me') {
      const user = getSessionUser(request, database);
      if (!user) {
        sendError(response, 401, 'Требуется действующая авторизация.');
        return true;
      }
      sendJson(response, 200, { user: publicUser(user) });
      return true;
    }

    const token = getSessionToken(request);
    if (token) revokeSession(database, token);
    sendEmpty(response, 204, { 'Set-Cookie': clearSessionCookie(request) });
    return true;
  } catch (error) {
    if (error instanceof AuthRequestError) {
      sendError(response, error.statusCode, error.message);
      return true;
    }

    console.error('Ошибка обработки маршрута авторизации.', error?.code ?? 'UNKNOWN');
    sendError(response, 500, 'Внутренняя ошибка сервера.');
    return true;
  }
}
