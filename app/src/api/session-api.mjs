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
    async cancelEvent(sessionId, eventId) {
      if (!sessionId) throw new TypeError("Не указана игровая сессия.");
      const cancellation = sessionEventCancellation(eventId);
      return run(() => http.post("/rest/v1/rpc/cancel_session_event", {
        p_session_id: sessionId, p_target_event_id: cancellation.eventData.target_event_id
      }));
    }
  });
}
