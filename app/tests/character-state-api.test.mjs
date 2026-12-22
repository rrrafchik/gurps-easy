import test from "node:test";
import assert from "node:assert/strict";
import { createCharacterStateApi } from "../src/api/character-state-api.mjs";

function makeApi() {
  const calls = [];
  const http = { post: async (...args) => { calls.push(args); return null; } };
  const session = { requestWithAuth: request => request() };
  return { api: createCharacterStateApi(http, session), calls, http };
}

test("reads state only through the filtered RPC", async () => {
  const { api, calls, http } = makeApi();
  http.post = async (...args) => { calls.push(args); return { id: "s1", character_id: "c1", current_hp: 9, current_fp: 8, body_state: {}, conditions: [], version: 1 }; };
  assert.equal((await api.get("c1")).currentHp, 9);
  assert.equal(calls[0][0], "/rest/v1/rpc/get_character_state");
  await assert.rejects(api.get(""), TypeError);
});

test("updates state with optimistic version and reports conflicts", async () => {
  const { api, calls, http } = makeApi();
  const state = { currentHp: 7, currentFp: 6, bodyState: {}, conditions: [] };
  http.post = async (...args) => { calls.push(args); return { id: "s1", character_id: "c1", current_hp: 7, current_fp: 6, body_state: {}, conditions: [], version: 2 }; };
  assert.equal((await api.update("c1", state, 1)).version, 2);
  assert.equal(calls[0][0], "/rest/v1/rpc/update_character_state");
  assert.equal(calls[0][1].p_expected_version, 1);
  http.post = async () => null;
  await assert.rejects(api.update("c1", state, 1), error => error.code === "CHARACTER_STATE_VERSION_CONFLICT");
});


test("lists campaign HP/FP only through the dedicated overview RPC", async () => {
  const { api, calls, http } = makeApi();
  http.post = async (...args) => {
    calls.push(args);
    return [{ character_id: "c1", character_name: "Hero", current_hp: 8, maximum_hp: 12, current_fp: 5, maximum_fp: 10 }];
  };
  const rows = await api.listCampaign("campaign-1");
  assert.equal(calls[0][0], "/rest/v1/rpc/list_campaign_character_states");
  assert.deepEqual(calls[0][1], { p_campaign_id: "campaign-1" });
  assert.equal(rows[0].current_hp, 8);
  assert.equal(rows[0].maximum_fp, 10);
  await assert.rejects(api.listCampaign(""), TypeError);
});

test("normalizes an empty campaign overview response", async () => {
  const { api, http } = makeApi();
  http.post = async () => null;
  assert.deepEqual(await api.listCampaign("campaign-1"), []);
});
