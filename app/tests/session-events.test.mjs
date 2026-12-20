import test from "node:test";
import assert from "node:assert/strict";
import { sessionEventCancellation, validateSessionEvent } from "../src/sessions/session-events.mjs";

test("validates extensible event type and preserves historical snapshots", () => {
  const input = { eventType: "weapon_used", eventData: { result: "hit" }, snapshot: { weapon: { name: "Сабля" }, skill: "Фехтование" } };
  const event = validateSessionEvent(input);
  assert.deepEqual(event.snapshot, input.snapshot);
  assert.notEqual(event.snapshot, input.snapshot);
});

test("rejects unsafe event type and non-object payloads", () => {
  for (const event of [
    { eventType: "Upper" }, { eventType: "a".repeat(101) },
    { eventType: "damage", eventData: [] }, { eventType: "damage", snapshot: [] }
  ]) assert.throws(() => validateSessionEvent(event), TypeError);
});

test("cancellation creates a reference event without deleting the original", () => {
  assert.deepEqual(sessionEventCancellation("event-123"), {
    eventType: "event_cancelled", eventData: { target_event_id: "event-123" }
  });
  assert.throws(() => sessionEventCancellation(""), TypeError);
});
