import { createHash, randomBytes } from 'node:crypto';
import { SESSION_TTL_MS } from './config.js';

const SESSION_TOKEN_BYTES = 32;
const SESSION_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/u;

export function hashSessionToken(token) {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

export function createSessionToken() {
  return randomBytes(SESSION_TOKEN_BYTES).toString('base64url');
}

export function isSessionToken(token) {
  return typeof token === 'string' && SESSION_TOKEN_PATTERN.test(token);
}

export function insertSession(database, userId, token, now = Date.now()) {
  const createdAt = new Date(now).toISOString();
  const expiresAt = new Date(now + SESSION_TTL_MS).toISOString();
  database.prepare(`
    INSERT INTO user_sessions (user_id, token_hash, created_at, expires_at)
    VALUES (?, ?, ?, ?)
  `).run(userId, hashSessionToken(token), createdAt, expiresAt);

  return { createdAt, expiresAt };
}

export function findSessionUser(database, token, now = Date.now()) {
  if (!isSessionToken(token)) return null;

  return database.prepare(`
    SELECT users.id, users.username, users.created_at
    FROM user_sessions
    JOIN users ON users.id = user_sessions.user_id
    WHERE user_sessions.token_hash = ?
      AND user_sessions.revoked_at IS NULL
      AND user_sessions.expires_at > ?
  `).get(hashSessionToken(token), new Date(now).toISOString()) ?? null;
}

export function revokeSession(database, token, now = Date.now()) {
  if (!isSessionToken(token)) return 0;

  const result = database.prepare(`
    UPDATE user_sessions
    SET revoked_at = ?
    WHERE token_hash = ? AND revoked_at IS NULL
  `).run(new Date(now).toISOString(), hashSessionToken(token));
  return result.changes;
}
