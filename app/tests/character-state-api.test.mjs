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
