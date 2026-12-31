import { sessionEventCancellation, validateSessionEvent } from "../sessions/session-events.mjs";

function fromSession(row) {
  if (!row) return null;
  return { id: row.id, campaignId: row.campaign_id, title: row.title, status: row.status,
    startedAt: row.started_at, endedAt: row.ended_at, createdBy: row.created_by, createdAt: row.created_at };
}

export function createSessionApi(http, session) {
  const run = request => session.requestWithAuth(request);
  return Object.freeze({
    async listCampaign(campaignId) {
      if (!campaignId) throw new TypeError("Не указана кампания.");
      const rows = await run(() => http.post("/rest/v1/rpc/list_campaign_game_sessions", { p_campaign_id: campaignId }));
      return Array.isArray(rows) ? rows.map(fromSession) : [];
    },
    async create(campaignId, title) {
      if (!campaignId) throw new TypeError("Не указана кампания.");
      const cleanTitle = String(title ?? "").trim();
      if (!cleanTitle || cleanTitle.length > 160) throw new TypeError("Название сессии должно содержать от 1 до 160 символов.");
      const row = await run(() => http.post("/rest/v1/rpc/create_game_session", { p_campaign_id: campaignId, p_title: cleanTitle }));
      return fromSession(row);
    },
    async get(sessionId) {
      if (!sessionId) throw new TypeError("Не указана игровая сессия.");
      return fromSession(await run(() => http.post("/rest/v1/rpc/get_game_session", { p_session_id: sessionId })));
    },
    async transition(sessionId, action) {
      if (!sessionId || !["start", "end"].includes(action)) throw new TypeError("Некорректный переход состояния сессии.");
      const row = await run(() => http.post("/rest/v1/rpc/transition_game_session", { p_session_id: sessionId, p_action: action }));
      if (!row) {
        const error = new Error("Сессия уже изменилась или недоступна.");
        error.code = "SESSION_STATE_CONFLICT";
        throw error;
      }
      return fromSession(row);
    },
    async appendEvent(sessionId, characterId, event) {
      if (!sessionId) throw new TypeError("Не указана игровая сессия.");
      const valid = validateSessionEvent(event);
      return run(() => http.post("/rest/v1/rpc/append_session_event", {
        p_session_id: sessionId, p_character_id: characterId ?? null,
        p_event_type: valid.eventType, p_event_data: valid.eventData, p_snapshot: valid.snapshot
      }));
    },
    async listEvents(sessionId) {
      if (!sessionId) throw new TypeError("Не указана игровая сессия.");
      const result = await run(() => http.post("/rest/v1/rpc/list_session_events", { p_session_id: sessionId }));
      return Array.isArray(result) ? result : [];
    },
    async createRollRequest(sessionId, characterId, request) {
      if (!sessionId || !characterId) throw new TypeError("Не указана сессия или персонаж.");
      const sourceType = request?.sourceType;
      if (!["attribute", "skill", "attack"].includes(sourceType)) throw new TypeError("Некорректный тип проверки.");
      if (typeof request?.idempotencyKey !== "string" || !request.idempotencyKey.trim()) {
        throw new TypeError("Не указан ключ безопасного повтора запроса броска.");
      }
      const sourceLabel = String(request.sourceLabel ?? "").trim();
      if (!sourceLabel || sourceLabel.length > 120) throw new TypeError("Укажите название проверки (до 120 символов).");
      for (const [key, value] of [["baseTarget", request.baseTarget], ["publicModifier", request.publicModifier ?? 0], ["privateModifier", request.privateModifier ?? 0]]) {
        if (!Number.isInteger(value)) throw new TypeError(`${key} должен быть целым числом.`);
      }
      const payload = {
        p_session_id: sessionId, p_character_id: characterId, p_source_type: sourceType,
        p_source_label: sourceLabel, p_base_target: request.baseTarget,
        p_public_modifier: request.publicModifier ?? 0, p_private_modifier: request.privateModifier ?? 0,
        p_idempotency_key: request.idempotencyKey
      };
      return run(() => http.post("/rest/v1/rpc/create_roll_request", payload));
    },
    async createSelfAttributeRoll(sessionId, characterId, attribute, publicModifier = 0, idempotencyKey) {
      if (!sessionId || !characterId || !["st", "dx", "iq", "ht"].includes(attribute)
        || typeof idempotencyKey !== "string" || !idempotencyKey.trim()) {
        throw new TypeError("Некорректная проверка характеристики или отсутствует ключ безопасного повтора.");
      }
      if (!Number.isInteger(publicModifier) || publicModifier < -30 || publicModifier > 30) throw new RangeError("Модификатор должен быть целым числом от −30 до +30.");
      return run(() => http.post("/rest/v1/rpc/create_self_attribute_roll", {
        p_session_id: sessionId, p_character_id: characterId, p_attribute: attribute,
        p_public_modifier: publicModifier, p_idempotency_key: idempotencyKey
      }));
    },
    async submitRollRequest(requestId, characterId, method, physicalTotal = null) {
      if (!requestId || !characterId || !["physical", "digital"].includes(method)) throw new TypeError("Некорректный бросок.");
      if (method === "physical" && (!Number.isInteger(physicalTotal) || physicalTotal < 3 || physicalTotal > 18)) {
        throw new RangeError("Сумма физических 3d6 должна быть целым числом от 3 до 18.");
      }
      if (method === "digital" && physicalTotal !== null) throw new TypeError("Электронный бросок не принимает ручную сумму.");
      return run(() => http.post("/rest/v1/rpc/submit_roll_request", {
        p_request_id: requestId, p_character_id: characterId, p_method: method, p_physical_total: physicalTotal
      }));
    },
    async listSessionRolls(sessionId) {
      if (!sessionId) throw new TypeError("Не указана игровая сессия.");
      const rows = await run(() => http.post("/rest/v1/rpc/list_session_rolls", { p_session_id: sessionId }));
      return Array.isArray(rows) ? rows : [];
    },
    async cancelEvent(sessionId, eventId) {
      if (!sessionId) throw new TypeError("Не указана игровая сессия.");
      const cancellation = sessionEventCancellation(eventId);
      return run(() => http.post("/rest/v1/rpc/cancel_session_event", {
        p_session_id: sessionId, p_target_event_id: cancellation.eventData.target_event_id
      }));
    }
  });
}
