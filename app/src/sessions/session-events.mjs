function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}

export function validateSessionEvent({ eventType, eventData = {}, snapshot = {} } = {}) {
  if (typeof eventType !== "string" || !/^[a-z][a-z0-9_]{0,99}$/.test(eventType)) {
    throw new TypeError("Тип события должен быть коротким идентификатором в нижнем регистре.");
  }
  if (!isRecord(eventData) || !isRecord(snapshot)) {
    throw new TypeError("Данные события и исторический снимок должны быть объектами.");
  }
  return Object.freeze({ eventType, eventData: structuredClone(eventData), snapshot: structuredClone(snapshot) });
}

export function sessionEventCancellation(eventId) {
  if (typeof eventId !== "string" || !eventId.trim()) throw new TypeError("Не указано отменяемое событие.");
  return Object.freeze({ eventType: "event_cancelled", eventData: Object.freeze({ target_event_id: eventId }) });
}
