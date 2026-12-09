import { getSessionUser, isSameOriginRequest } from '../auth/request-context.js';
import { codeAttemptLimiter } from '../auth/code-attempt-limiter.js';
import { generateAvailableShortCode, hashShortCode, SHORT_CODE_PATTERN } from '../short-codes.js';

const COLLECTION_ROUTE = /^\/api\/campaigns\/([^/]+)\/invitations$/u;
const REVOKE_ROUTE = /^\/api\/campaigns\/([^/]+)\/invitations\/([^/]+)\/revoke$/u;
const REDEEM_ROUTE = '/api/campaign-invitations/redeem';
const MAX_BODY_BYTES = 4096;
const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const INVALID_CODE = Object.freeze({
  status: 400,
  code: 'invalid_invitation_code',
  message: 'Код приглашения недействителен или больше не действует.'
});

class InvitationRequestError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function sendJson(response, status, body) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  });
  response.end(JSON.stringify(body));
}

function sendError(response, status, code, message) {
  sendJson(response, status, { error: message, code });
}

function parseId(value, label) {
  if (!/^[1-9]\d*$/u.test(value)) {
    throw new InvitationRequestError(400, `invalid_${label}_id`, 'Некорректный идентификатор.');
  }
  const id = Number(value);
  if (!Number.isSafeInteger(id)) {
    throw new InvitationRequestError(400, `invalid_${label}_id`, 'Некорректный идентификатор.');
  }
  return id;
}

async function readJson(request) {
  if (!/^application\/json(?:\s*;|$)/iu.test(request.headers['content-type'] ?? '')) {
    throw new InvitationRequestError(415, 'invalid_request', 'Ожидается JSON-запрос.');
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      throw new InvitationRequestError(413, 'request_too_large', 'Размер запроса слишком велик.');
    }
    chunks.push(chunk);
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('Expected object');
    return body;
  } catch {
    throw new InvitationRequestError(400, 'invalid_request', 'Некорректный JSON-запрос.');
  }
}

function assertEmptyBody(body) {
  if (Object.keys(body).length > 0) {
    throw new InvitationRequestError(400, 'invalid_request', 'Тело запроса не должно содержать полей.');
  }
}

function unavailableCodeError() {
  return new InvitationRequestError(INVALID_CODE.status, INVALID_CODE.code, INVALID_CODE.message);
}

function rollbackIfNeeded(database) {
  if (!database.isTransaction) return;
  try {
    database.exec('ROLLBACK');
  } catch {
    // Keep the original error.
  }
}

function isMembershipUniqueError(error) {
  return error?.code === 'ERR_SQLITE_CONSTRAINT_UNIQUE' ||
    /UNIQUE constraint failed: campaign_members\.campaign_id, campaign_members\.user_id/iu.test(error?.message ?? '');
}

function invitationStatus(row, now = Date.now()) {
  if (row.revoked_at) return 'revoked';
  if (row.expires_at && Date.parse(row.expires_at) <= now) return 'expired';
  return 'active';
}

function publicInvitation(row) {
  return {
    id: Number(row.id),
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    revokedAt: row.revoked_at,
    status: invitationStatus(row)
  };
}

function ensureCampaignMaster(database, campaignId, userId) {
  const campaign = database.prepare(`
    SELECT id FROM campaigns WHERE id = ? AND master_user_id = ?
  `).get(campaignId, userId);
  if (!campaign) throw new InvitationRequestError(404, 'not_found', 'Кампания не найдена.');
}

async function createInvitation(request, response, database, user, campaignId) {
  if (!isSameOriginRequest(request)) {
    throw new InvitationRequestError(403, 'same_origin_required', 'Запрос должен быть отправлен с того же источника.');
  }
  assertEmptyBody(await readJson(request));

  const createdAt = new Date();
  const expiresAt = new Date(createdAt.getTime() + INVITATION_TTL_MS);
  database.exec('BEGIN IMMEDIATE');
  try {
    ensureCampaignMaster(database, campaignId, user.id);
    const { code, hash: codeHash } = generateAvailableShortCode((hash) => Boolean(
      database.prepare('SELECT 1 AS used FROM campaign_invite_codes WHERE code_hash = ?').get(hash)
    ));
    const result = database.prepare(`
      INSERT INTO campaign_invite_codes (
        campaign_id, created_by_user_id, code_hash, created_at, expires_at
      ) VALUES (?, ?, ?, ?, ?)
    `).run(campaignId, user.id, codeHash, createdAt.toISOString(), expiresAt.toISOString());
    database.exec('COMMIT');
    sendJson(response, 201, {
      invitation: {
        id: Number(result.lastInsertRowid),
        code,
        createdAt: createdAt.toISOString(),
        expiresAt: expiresAt.toISOString(),
        revokedAt: null,
        status: 'active'
      }
    });
  } catch (error) {
    rollbackIfNeeded(database);
    throw error;
  }
}

function listInvitations(response, database, user, campaignId) {
  ensureCampaignMaster(database, campaignId, user.id);
  const invitations = database.prepare(`
    SELECT id, created_at, expires_at, revoked_at
    FROM campaign_invite_codes
    WHERE campaign_id = ?
    ORDER BY created_at DESC, id DESC
  `).all(campaignId).map(publicInvitation);
  sendJson(response, 200, { invitations });
}

async function revokeInvitation(request, response, database, user, campaignId, invitationId) {
  if (!isSameOriginRequest(request)) {
    throw new InvitationRequestError(403, 'same_origin_required', 'Запрос должен быть отправлен с того же источника.');
  }
  assertEmptyBody(await readJson(request));
  const revokedAt = new Date().toISOString();
  database.exec('BEGIN IMMEDIATE');
  try {
    ensureCampaignMaster(database, campaignId, user.id);
    const invitation = database.prepare(`
      SELECT id, created_at, expires_at, revoked_at
      FROM campaign_invite_codes
      WHERE id = ? AND campaign_id = ?
    `).get(invitationId, campaignId);
    if (!invitation) throw new InvitationRequestError(404, 'not_found', 'Приглашение не найдено.');
    if (!invitation.revoked_at) {
      database.prepare(`
        UPDATE campaign_invite_codes SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL
      `).run(revokedAt, invitationId);
      invitation.revoked_at = revokedAt;
    }
    database.exec('COMMIT');
    sendJson(response, 200, { invitation: publicInvitation(invitation) });
  } catch (error) {
    rollbackIfNeeded(database);
    throw error;
  }
}

async function redeemInvitation(request, response, database, user) {
  if (!isSameOriginRequest(request)) {
    throw new InvitationRequestError(403, 'same_origin_required', 'Запрос должен быть отправлен с того же источника.');
  }
  const body = await readJson(request);
  if (Object.keys(body).some((key) => key !== 'code') || typeof body.code !== 'string') {
    throw new InvitationRequestError(400, 'invalid_request', 'Передайте только поле code.');
  }
  const code = body.code.trim();
  if (!SHORT_CODE_PATTERN.test(code)) throw unavailableCodeError();
  if (!codeAttemptLimiter.allow(request, user.id)) throw unavailableCodeError();

  database.exec('BEGIN IMMEDIATE');
  try {
    const now = new Date().toISOString();
    const invitation = database.prepare(`
      SELECT i.id AS invitation_id, c.id, c.master_user_id, c.name, c.description,
        c.created_at, c.updated_at
      FROM campaign_invite_codes i
      JOIN campaigns c ON c.id = i.campaign_id
      WHERE i.code_hash = ?
        AND i.revoked_at IS NULL
        AND (i.expires_at IS NULL OR i.expires_at > ?)
      LIMIT 1
    `).get(hashShortCode(code), now);
    if (!invitation) throw unavailableCodeError();

    if (Number(invitation.master_user_id) === Number(user.id)) {
      throw new InvitationRequestError(409, 'campaign_master_cannot_join', 'Мастер не может вступить игроком в собственную кампанию.');
    }
    const existingMembership = database.prepare(`
      SELECT 1 AS membership_exists FROM campaign_members WHERE campaign_id = ? AND user_id = ?
    `).get(invitation.id, user.id);
    if (existingMembership) {
      throw new InvitationRequestError(409, 'already_campaign_member', 'Вы уже состоите в этой кампании.');
    }

    database.prepare(`
      INSERT INTO campaign_members (campaign_id, user_id, joined_at) VALUES (?, ?, ?)
    `).run(invitation.id, user.id, now);
    database.exec('COMMIT');
    sendJson(response, 200, {
      campaign: {
        id: Number(invitation.id),
        name: invitation.name,
        description: invitation.description,
        role: 'player',
        createdAt: invitation.created_at,
        updatedAt: invitation.updated_at
      }
    });
  } catch (error) {
    rollbackIfNeeded(database);
    if (isMembershipUniqueError(error)) {
      throw new InvitationRequestError(409, 'already_campaign_member', 'Вы уже состоите в этой кампании.');
    }
    throw error;
  }
}

export async function handleCampaignInvitationRequest(request, response, { database } = {}) {
  let pathname;
  try {
    pathname = new URL(request.url, 'http://localhost').pathname;
  } catch {
    sendError(response, 400, 'invalid_url', 'Некорректный URL запроса.');
    return true;
  }
  const collectionMatch = COLLECTION_ROUTE.exec(pathname);
  const revokeMatch = REVOKE_ROUTE.exec(pathname);
  const isRedeem = pathname === REDEEM_ROUTE;
  if (!collectionMatch && !revokeMatch && !isRedeem) return false;

  try {
    const user = getSessionUser(request, database);
    if (!user) {
      sendError(response, 401, 'authentication_required', 'Требуется действующая авторизация.');
      return true;
    }
    if (isRedeem) {
      if (request.method !== 'POST') {
        response.writeHead(405, { Allow: 'POST' }).end();
        return true;
      }
      await redeemInvitation(request, response, database, user);
      return true;
    }

    const campaignId = parseId((collectionMatch ?? revokeMatch)[1], 'campaign');
    if (collectionMatch) {
      if (request.method === 'GET') {
        listInvitations(response, database, user, campaignId);
        return true;
      }
      if (request.method !== 'POST') {
        response.writeHead(405, { Allow: 'GET, POST' }).end();
        return true;
      }
      await createInvitation(request, response, database, user, campaignId);
      return true;
    }

    if (request.method !== 'POST') {
      response.writeHead(405, { Allow: 'POST' }).end();
      return true;
    }
    const invitationId = parseId(revokeMatch[2], 'invitation');
    await revokeInvitation(request, response, database, user, campaignId, invitationId);
  } catch (error) {
    if (error instanceof InvitationRequestError) {
      sendError(response, error.status, error.code, error.message);
      return true;
    }
    console.error('Ошибка обработки приглашения кампании.', error?.code ?? 'UNKNOWN');
    sendError(response, 500, 'internal_error', 'Не удалось обработать приглашение. Попробуйте позже.');
  }
  return true;
}
