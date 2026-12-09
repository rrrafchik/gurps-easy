import { getSessionUser, isSameOriginRequest } from '../auth/request-context.js';
import { hasActiveMasterActivation } from '../master-activations.js';

const MAX_BODY_BYTES = 16 * 1024;
const MAX_NAME_LENGTH = 100;
const MAX_DESCRIPTION_LENGTH = 5000;
const CAMPAIGN_ID_ROUTE = /^\/api\/campaigns\/([^/]+)(?:\/(members))?$/u;

class CampaignRequestError extends Error {
  constructor(statusCode, message, code) {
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

function sendError(response, statusCode, message, code) {
  sendJson(response, statusCode, { error: message, ...(code ? { code } : {}) });
}

function parseId(value) {
  if (!/^[1-9]\d*$/u.test(value)) {
    throw new CampaignRequestError(400, 'Некорректный идентификатор кампании.', 'invalid_campaign_id');
  }
  const id = Number(value);
  if (!Number.isSafeInteger(id)) {
    throw new CampaignRequestError(400, 'Некорректный идентификатор кампании.', 'invalid_campaign_id');
  }
  return id;
}

async function readJsonBody(request) {
  const contentType = request.headers['content-type'] ?? '';
  if (!/^application\/json(?:\s*;|$)/iu.test(contentType)) {
    throw new CampaignRequestError(415, 'Ожидается JSON-запрос.', 'invalid_content_type');
  }

  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      throw new CampaignRequestError(413, 'Размер запроса слишком велик.', 'request_too_large');
    }
    chunks.push(chunk);
  }
  if (size === 0) throw new CampaignRequestError(400, 'Тело запроса обязательно.', 'invalid_request');

  let body;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new CampaignRequestError(400, 'Некорректный JSON.', 'invalid_request');
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new CampaignRequestError(400, 'Ожидается JSON-объект.', 'invalid_request');
  }
  return body;
}

function validateFields(body, { creating = false } = {}) {
  const allowedFields = new Set(['name', 'description']);
  if (Object.keys(body).some((key) => !allowedFields.has(key))) {
    throw new CampaignRequestError(400, 'Запрос содержит неподдерживаемые поля.', 'unknown_fields');
  }
  if (creating && !Object.hasOwn(body, 'name')) {
    throw new CampaignRequestError(400, 'Название кампании обязательно.', 'invalid_name');
  }
  if (Object.hasOwn(body, 'name')) {
    if (typeof body.name !== 'string' || body.name.trim().length === 0) {
      throw new CampaignRequestError(400, 'Название кампании не может быть пустым.', 'invalid_name');
    }
    if (body.name.trim().length > MAX_NAME_LENGTH) {
      throw new CampaignRequestError(400, `Название кампании не должно превышать ${MAX_NAME_LENGTH} символов.`, 'invalid_name');
    }
  }
  if (Object.hasOwn(body, 'description') && body.description !== null) {
    if (typeof body.description !== 'string') {
      throw new CampaignRequestError(400, 'Описание должно быть текстом или null.', 'invalid_description');
    }
    if (body.description.length > MAX_DESCRIPTION_LENGTH) {
      throw new CampaignRequestError(400, `Описание не должно превышать ${MAX_DESCRIPTION_LENGTH} символов.`, 'invalid_description');
    }
  }
  if (!creating && Object.keys(body).length === 0) {
    throw new CampaignRequestError(400, 'Укажите хотя бы одно поле для изменения.', 'empty_update');
  }
}

function campaignSummary(row, role) {
  return {
    id: Number(row.id),
    name: row.name,
    description: row.description,
    role,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function findAccessibleCampaign(database, campaignId, userId) {
  return database.prepare(`
    SELECT c.id, c.master_user_id, c.name, c.description, c.created_at, c.updated_at,
      master.username AS master_username
    FROM campaigns c
    JOIN users master ON master.id = c.master_user_id
    WHERE c.id = ?
      AND (
        c.master_user_id = ?
        OR EXISTS (
          SELECT 1 FROM campaign_members m
          WHERE m.campaign_id = c.id AND m.user_id = ?
        )
      )
  `).get(campaignId, userId, userId) ?? null;
}

function parseCampaignFields(body, options) {
  validateFields(body, options);
  const fields = {};
  if (Object.hasOwn(body, 'name')) fields.name = body.name.trim();
  if (Object.hasOwn(body, 'description')) fields.description = body.description === '' ? null : body.description;
  return fields;
}

async function handleCampaignRequest(request, response, database, user, pathname) {
  const now = new Date().toISOString();

  if (pathname === '/api/campaigns') {
    if (request.method === 'GET') {
      const campaigns = database.prepare(`
        SELECT c.id, c.name, c.description, c.created_at, c.updated_at,
          CASE WHEN c.master_user_id = ? THEN 'master' ELSE 'player' END AS role
        FROM campaigns c
        WHERE c.master_user_id = ?
          OR EXISTS (
            SELECT 1 FROM campaign_members m
            WHERE m.campaign_id = c.id AND m.user_id = ?
          )
        ORDER BY c.updated_at DESC, c.id DESC
      `).all(user.id, user.id, user.id).map((row) => campaignSummary(row, row.role));
      sendJson(response, 200, { campaigns, canCreate: hasActiveMasterActivation(database, user.id) });
      return;
    }
    if (request.method !== 'POST') {
      response.writeHead(405, { Allow: 'GET, POST' }).end();
      return;
    }
    if (!isSameOriginRequest(request)) {
      throw new CampaignRequestError(403, 'Запрос должен быть отправлен с того же источника.', 'same_origin_required');
    }
    const fields = parseCampaignFields(await readJsonBody(request), { creating: true });
    database.exec('BEGIN IMMEDIATE');
    try {
      if (!hasActiveMasterActivation(database, user.id)) {
        throw new CampaignRequestError(403, 'Создание кампаний доступно пользователям с действующей активацией мастера.', 'master_activation_required');
      }
      const result = database.prepare(`
        INSERT INTO campaigns (master_user_id, name, description, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?)
      `).run(user.id, fields.name, fields.description ?? null, now, now);
      database.exec('COMMIT');
      sendJson(response, 201, {
        campaign: {
          id: Number(result.lastInsertRowid),
          name: fields.name,
          description: fields.description ?? null,
          role: 'master',
          createdAt: now,
          updatedAt: now
        }
      });
    } catch (error) {
      if (database.isTransaction) database.exec('ROLLBACK');
      throw error;
    }
    return;
  }

  const routeMatch = CAMPAIGN_ID_ROUTE.exec(pathname);
  if (!routeMatch) throw new CampaignRequestError(404, 'Не найдено.', 'not_found');
  const campaignId = parseId(routeMatch[1]);
  const isMembersRoute = Boolean(routeMatch[2]);

  if (isMembersRoute) {
    if (request.method !== 'GET') {
      response.writeHead(405, { Allow: 'GET' }).end();
      return;
    }
    const campaign = findAccessibleCampaign(database, campaignId, user.id);
    if (!campaign) throw new CampaignRequestError(404, 'Кампания не найдена.', 'not_found');
    const members = database.prepare(`
      SELECT u.id AS user_id, u.username, m.joined_at
      FROM campaign_members m
      JOIN users u ON u.id = m.user_id
      WHERE m.campaign_id = ?
      ORDER BY m.joined_at ASC, u.id ASC
    `).all(campaignId).map((row) => ({
      userId: Number(row.user_id), username: row.username, role: 'player', joinedAt: row.joined_at
    }));
    sendJson(response, 200, {
      master: { username: campaign.master_username, role: 'master' },
      members
    });
    return;
  }

  if (request.method === 'GET') {
    const campaign = findAccessibleCampaign(database, campaignId, user.id);
    if (!campaign) throw new CampaignRequestError(404, 'Кампания не найдена.', 'not_found');
    const role = Number(campaign.master_user_id) === Number(user.id) ? 'master' : 'player';
    sendJson(response, 200, { campaign: campaignSummary(campaign, role) });
    return;
  }

  if (request.method !== 'PATCH') {
    response.writeHead(405, { Allow: 'GET, PATCH' }).end();
    return;
  }
  if (!isSameOriginRequest(request)) {
    throw new CampaignRequestError(403, 'Запрос должен быть отправлен с того же источника.', 'same_origin_required');
  }
  const fields = parseCampaignFields(await readJsonBody(request));
  const campaign = findAccessibleCampaign(database, campaignId, user.id);
  if (!campaign) throw new CampaignRequestError(404, 'Кампания не найдена.', 'not_found');
  if (Number(campaign.master_user_id) !== Number(user.id)) {
    throw new CampaignRequestError(403, 'Изменять кампанию может только её мастер.', 'campaign_master_required');
  }

  const name = fields.name ?? campaign.name;
  const description = Object.hasOwn(fields, 'description') ? fields.description : campaign.description;
  database.prepare(`
    UPDATE campaigns SET name = ?, description = ?, updated_at = ? WHERE id = ?
  `).run(name, description, now, campaignId);
  sendJson(response, 200, {
    campaign: campaignSummary({
      id: campaign.id, name, description, created_at: campaign.created_at, updated_at: now
    }, 'master')
  });
}

export async function handleCampaignsRequest(request, response, { database } = {}) {
  let pathname;
  try {
    pathname = new URL(request.url, 'http://localhost').pathname;
  } catch {
    sendError(response, 400, 'Некорректный URL запроса.', 'invalid_url');
    return true;
  }
  if (pathname !== '/api/campaigns' && !pathname.startsWith('/api/campaigns/')) return false;

  try {
    const user = getSessionUser(request, database);
    if (!user) {
      sendError(response, 401, 'Требуется действующая авторизация.', 'authentication_required');
      return true;
    }
    await handleCampaignRequest(request, response, database, user, pathname);
  } catch (error) {
    if (error instanceof CampaignRequestError) {
      sendError(response, error.statusCode, error.message, error.code);
      return true;
    }
    console.error('Ошибка обработки API кампаний.', error?.code ?? 'UNKNOWN');
    sendError(response, 500, 'Внутренняя ошибка сервера.', 'internal_error');
  }
  return true;
}
