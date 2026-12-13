import test from "node:test";
import assert from "node:assert/strict";
import { createCharacterApi } from "../src/api/character-api.mjs";
import { emptyCharacterData } from "../src/character-data.mjs";

function harness() {
  const calls = [];
  const http = {
    get: async path => { calls.push(["GET", path]); return []; },
    post: async (path, body, options) => {
      calls.push(["POST", path, body, options]);
      return [{ id: "ch1", ...body, version: 1 }];
    },
    patch: async (path, body, options) => {
      calls.push(["PATCH", path, body, options]);
      return [{ id: "ch1", ...body, version: 2 }];
    }
  };
  return {
    api: createCharacterApi(http, { requestWithAuth: request => request() }),
    calls,
    http
  };
}

test("lists only active characters in the selected campaign", async () => {
  const { api, calls } = harness();
  await api.list("campaign 1");
  assert.match(calls[0][1], /campaign_id=eq\.campaign%201/);
  assert.match(calls[0][1], /archived_at=is\.null/);
});

test("creates a character with normalized descriptive fields and object data", async () => {
  const { api, calls } = harness();
  const result = await api.create({
    campaignId: "c1", ownerId: "u1", name: "  Элара  ",
    concept: " Следопыт ", data: emptyCharacterData()
  });
  assert.equal(result.name, "Элара");
  assert.deepEqual(calls[0][2], {
    campaign_id: "c1", owner_id: "u1", name: "Элара",
    concept: "Следопыт", data: emptyCharacterData()
  });
  assert.equal(calls[0][3].headers.Prefer, "return=representation");
});

test("rejects missing ids, blank or oversized names, long concept and non-object data", async () => {
  const { api } = harness();
  await assert.rejects(api.create({ name: "x" }), TypeError);
  await assert.rejects(api.create({ campaignId: "c1", ownerId: "u1", name: " " }), TypeError);
  await assert.rejects(api.create({ campaignId: "c1", ownerId: "u1", name: "x".repeat(121) }), TypeError);
  await assert.rejects(api.create({ campaignId: "c1", ownerId: "u1", name: "x", concept: "x".repeat(501) }), TypeError);
  await assert.rejects(api.create({ campaignId: "c1", ownerId: "u1", name: "x", data: [] }), TypeError);
  await assert.rejects(api.create({ campaignId: "c1", ownerId: "u1", name: "x", data: { schema_version: 2 } }), /версия структуры/);
  await assert.rejects(api.create({ campaignId: "c1", ownerId: "u1", name: "x", data: { ...emptyCharacterData(), attributes: { st: "10" } } }), /должна быть числом/);
});

test("loads persisted section visibility with the character", async () => {
  const { api, calls } = harness();
  await api.get("ch1");
  assert.match(calls[0][1], /visible_sections/);
});

test("persists all section visibility flags independently from character version", async () => {
  const { api, calls } = harness();
  const visibility = {
    general: true, attributes: true, skills: false, advantages: true,
    disadvantages: false, combat: true, equipment: false, notes: true
  };
  await api.updateVisibility("ch1", visibility);
  assert.deepEqual(calls[0][2], { visible_sections: visibility });
  assert.match(calls[0][1], /id=eq\.ch1/);
  assert.doesNotMatch(calls[0][1], /version=eq/);
  await assert.rejects(api.updateVisibility("ch1", { skills: false }), /видимость всех разделов/);
  await assert.rejects(api.updateVisibility("", visibility), TypeError);
});

test("updates only supplied fields and requires optimistic version", async () => {
  const { api, calls } = harness();
  const result = await api.update("ch1", {
    name: "Элара II", expectedVersion: 1, data: { ...emptyCharacterData(), notes: "Обновлено" }
  });
  assert.equal(result.version, 2);
  assert.deepEqual(calls[0][2], { name: "Элара II", data: { ...emptyCharacterData(), notes: "Обновлено" } });
  assert.match(calls[0][1], /version=eq\.1/);
  await assert.rejects(api.update("ch1", { name: "x" }), TypeError);
  await assert.rejects(api.update("ch1", { expectedVersion: 1 }), TypeError);
});

test("reports a version conflict when no row matches the expected version", async () => {
  const { api, http } = harness();
  http.patch = async () => [];
  await assert.rejects(
    api.update("ch1", { name: "Элара", expectedVersion: 1 }),
    error => error.code === "CHARACTER_VERSION_CONFLICT"
  );
});
