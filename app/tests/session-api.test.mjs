import test from "node:test";
import assert from "node:assert/strict";
import { createSessionApi } from "../src/api/session-api.mjs";

function makeApi() {
  const calls = [];
  const http = { post: async (...args) => { calls.push(args); return null; } };
  const session = { requestWithAuth: request => request() };
  return { api: createSessionApi(http, session), calls, http };
}

test("creates and reads a session through permission-checked RPCs", async () => {
  const { api, calls, http } = makeApi();
  http.post = async (...args) => { calls.push(args); return { id: "s1", campaign_id: "c1", title: "Игра", status: "planned" }; };
  assert.equal((await api.create("c1", " Игра ")).title, "Игра");
  assert.equal(calls[0][0], "/rest/v1/rpc/create_game_session");
  assert.equal((await api.get("s1")).id, "s1");
  await assert.rejects(api.create("c1", " "), TypeError);
});

test("transitions session and appends/list/cancels immutable events", async () => {
  const { api, calls, http } = makeApi();
  http.post = async (...args) => { calls.push(args); return args[0].endsWith("transition_game_session") ? { id: "s1", status: "active" } : { id: "e1" }; };
  assert.equal((await api.transition("s1", "start")).status, "active");
  await api.appendEvent("s1", "ch1", { eventType: "weapon_used", snapshot: { weapon: "Меч" } });
  assert.equal(calls[1][1].p_snapshot.weapon, "Меч");
  await api.listEvents("s1");
  await api.cancelEvent("s1", "e1");
  assert.equal(calls.at(-1)[0], "/rest/v1/rpc/cancel_session_event");
  await assert.rejects(api.transition("s1", "active"), TypeError);
});

test("reports invalid transition state", async () => {
  const { api, http } = makeApi();
  http.post = async () => null;
  await assert.rejects(api.transition("s1", "start"), error => error.code === "SESSION_STATE_CONFLICT");
});


test("lists campaign sessions through the room RPC", async () => {
  const { api, calls, http } = makeApi();
  http.post = async (...args) => {
    calls.push(args);
    return [{ id: "s1", campaign_id: "c1", title: "Сцена", status: "planned" }];
  };
  const rows = await api.listCampaign("c1");
  assert.equal(calls[0][0], "/rest/v1/rpc/list_campaign_game_sessions");
  assert.deepEqual(calls[0][1], { p_campaign_id: "c1" });
  assert.equal(rows[0].campaignId, "c1");
  assert.equal(rows[0].status, "planned");
  await assert.rejects(api.listCampaign(""), TypeError);
});

test("normalizes an empty campaign session list", async () => {
  const { api, http } = makeApi();
  http.post = async () => null;
  assert.deepEqual(await api.listCampaign("c1"), []);
});


test("creates roll requests through the dedicated RPC with supplied idempotency key", async () => {
  const { api, calls, http } = makeApi();
  http.post = async (...args) => { calls.push(args); return { id: "r1", status: "pending" }; };
  const result = await api.createRollRequest("s1", "c1", {
    sourceType: "skill", sourceLabel: "Фехтование", baseTarget: 13,
    publicModifier: -2, privateModifier: 1, idempotencyKey: "11111111-1111-4111-8111-111111111111"
  });
  assert.equal(result.id, "r1");
  assert.equal(calls[0][0], "/rest/v1/rpc/create_roll_request");
  assert.equal(calls[0][1].p_private_modifier, 1);
  assert.equal(calls[0][1].p_idempotency_key, "11111111-1111-4111-8111-111111111111");
  await assert.rejects(api.createRollRequest("s1", "c1", {
    sourceType: "skill", sourceLabel: "Фехтование", baseTarget: 13
  }), TypeError);
});

test("validates physical roll boundaries and sends digital rolls without client dice", async () => {
  const { api, calls, http } = makeApi();
  http.post = async (...args) => { calls.push(args); return { id: "r1", status: "submitted" }; };
  await assert.rejects(api.submitRollRequest("r1", "c1", "physical", 2), RangeError);
  await assert.rejects(api.submitRollRequest("r1", "c1", "physical", 19), RangeError);
  await api.submitRollRequest("r1", "c1", "physical", 18);
  await api.submitRollRequest("r2", "c1", "digital");
  assert.equal(calls[0][1].p_physical_total, 18);
  assert.equal(calls[1][1].p_physical_total, null);
});

test("lists role-filtered session rolls", async () => {
  const { api, calls, http } = makeApi();
  http.post = async (...args) => { calls.push(args); return [{ id: "r1", target: 12, rolled_total: 9 }]; };
  const rows = await api.listSessionRolls("s1");
  assert.equal(calls[0][0], "/rest/v1/rpc/list_session_rolls");
  assert.equal(rows[0].target, 12);
});


test("creates self-initiated attribute checks through the server-derived target RPC", async () => {
  const { api, calls, http } = makeApi();
  http.post = async (...args) => { calls.push(args); return { id: "r-self", status: "pending" }; };
  const result = await api.createSelfAttributeRoll("s1", "c1", "dx", -2, "11111111-1111-4111-8111-111111111111");
  assert.equal(result.id, "r-self");
  assert.equal(calls[0][0], "/rest/v1/rpc/create_self_attribute_roll");
  assert.equal(calls[0][1].p_attribute, "dx");
  assert.equal(calls[0][1].p_idempotency_key, "11111111-1111-4111-8111-111111111111");
  await assert.rejects(api.createSelfAttributeRoll("s1", "c1", "st", 0), TypeError);
  await assert.rejects(api.createSelfAttributeRoll("s1", "c1", "skill", 0, "key"), TypeError);
  await assert.rejects(api.createSelfAttributeRoll("s1", "c1", "st", 31, "11111111-1111-4111-8111-111111111111"), RangeError);
});
