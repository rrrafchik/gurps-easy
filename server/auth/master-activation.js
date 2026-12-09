import { getSessionUser, isSameOriginRequest } from './request-context.js';
import { hasActiveMasterActivation } from '../master-activations.js';
import { codeAttemptLimiter } from './code-attempt-limiter.js';
import { hashShortCode, SHORT_CODE_PATTERN } from '../short-codes.js';

const ROUTE = '/api/master-activation/redeem';
const MAX_BODY_BYTES = 16 * 1024;
const INVALID_CODE = Object.freeze({
  statusCode: 400,
  code: 'invalid_activation_code',
  message: 'Код активации недействителен или уже использован.'
});

class ActivationRequestError extends Error {
  constructor(statusCode, code, message) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

function sendJson(response, statusCode, body) {
  response.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  });
  response.end(JSON.stringify(body));
}

function sendError(response, statusCode, code, message) {
  sendJson(response, statusCode, { error: message, code });
}

async function readCode(request) {
  const contentType = request.headers['content-type'] ?? '';
  if (!/^application\/json(?:\s*;|$)/iu.test(contentType)) {
    throw new ActivationRequestError(415, 'invalid_request', 'Ожидается JSON-запрос.');
  }

  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      throw new ActivationRequestError(413, 'request_too_large', 'Размер запроса слишком велик.');
    }
    chunks.push(chunk);
  }
  let body;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new ActivationRequestError(400, 'invalid_request', 'Некорректный JSON-запрос.');
  }
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      Object.keys(body).some((key) => key !== 'code') || typeof body.code !== 'string') {
    throw new ActivationRequestError(400, 'invalid_request', 'Передайте только поле code.');
  }
  const code = body.code.trim();
  if (!SHORT_CODE_PATTERN.test(code)) throw new ActivationRequestError(INVALID_CODE.statusCode, INVALID_CODE.code, INVALID_CODE.message);
  return code;
}

function rollbackIfNeeded(database) {
  if (!database.isTransaction) return;
  try {
    database.exec('ROLLBACK');
  } catch {
    // Keep the original error.
  }
}

function isUniqueConstraint(error) {
  return error?.code === 'ERR_SQLITE_CONSTRAINT_UNIQUE' ||
    /UNIQUE constraint failed: master_activations\.redeemed_by_user_id/iu.test(error?.message ?? '');
}

async function redeem(request, database, userId, code) {
  if (!codeAttemptLimiter.allow(request, userId)) {
    throw new ActivationRequestError(INVALID_CODE.statusCode, INVALID_CODE.code, INVALID_CODE.message);
  }
  const redeemedAt = new Date().toISOString();
  database.exec('BEGIN IMMEDIATE');
  try {
    if (hasActiveMasterActivation(database, userId)) {
      throw new ActivationRequestError(
        409,
        'master_activation_already_active',
        'Право мастера уже активно для этого аккаунта.'
      );
    }

    const result = database.prepare(`
      UPDATE master_activations
      SET redeemed_by_user_id = ?, redeemed_at = ?
      WHERE code_hash = ?
        AND redeemed_by_user_id IS NULL
        AND redeemed_at IS NULL
        AND revoked_at IS NULL
    `).run(userId, redeemedAt, hashShortCode(code));
    if (result.changes !== 1) {
      throw new ActivationRequestError(INVALID_CODE.statusCode, INVALID_CODE.code, INVALID_CODE.message);
    }
    database.exec('COMMIT');
  } catch (error) {
    rollbackIfNeeded(database);
    throw error;
  }
}

export async function handleMasterActivationRequest(request, response, { database } = {}) {
  let pathname;
  try {
    pathname = new URL(request.url, 'http://localhost').pathname;
  } catch {
    sendError(response, 400, 'invalid_url', 'Некорректный URL запроса.');
    return true;
  }
  if (pathname !== ROUTE) return false;

  try {
    const user = getSessionUser(request, database);
    if (!user) {
      sendError(response, 401, 'authentication_required', 'Требуется действующая авторизация.');
      return true;
    }
    if (request.method !== 'POST') {
      response.writeHead(405, { Allow: 'POST' }).end();
      return true;
    }
    if (!isSameOriginRequest(request)) {
      sendError(response, 403, 'same_origin_required', 'Запрос должен быть отправлен с того же источника.');
      return true;
    }

    const code = await readCode(request);
    await redeem(request, database, user.id, code);
    sendJson(response, 200, { active: true });
  } catch (error) {
    if (error instanceof ActivationRequestError) {
      sendError(response, error.statusCode, error.code, error.message);
      return true;
    }
    if (isUniqueConstraint(error)) {
      sendError(response, 409, 'master_activation_already_active', 'Право мастера уже активно для этого аккаунта.');
      return true;
    }
    console.error('Ошибка обработки активации мастера.', error?.code ?? 'UNKNOWN');
    sendError(response, 500, 'internal_error', 'Не удалось обработать активацию. Попробуйте позже.');
  }
  return true;
}
