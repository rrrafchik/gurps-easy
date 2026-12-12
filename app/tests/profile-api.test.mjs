import test from "node:test";
import assert from "node:assert/strict";
import { createProfileApi } from "../src/api/profile-api.mjs";

test("reads only the current user's allowed profile fields", async () => {
  let path;
  const api = createProfileApi({ get: async value => { path = value; return [{ id: "u1", display_name: "Игрок" }]; } });
  assert.equal((await api.getCurrent("u1")).id, "u1");
  assert.equal(path, "/rest/v1/profiles?id=eq.u1&select=id,display_name,locale,avatar_path,created_at,updated_at");
});

test("updates only supplied editable fields for current user", async () => {
  let call;
  const api = createProfileApi({ patch: async (...args) => { call = args; return [{ display_name: "Новое имя" }]; } });
  await api.updateCurrent("u1", { displayName: " Новое имя ", locale: "ru" });
  assert.equal(call[0], "/rest/v1/profiles?id=eq.u1");
  assert.deepEqual(call[1], { display_name: "Новое имя", locale: "ru" });
  assert.deepEqual(call[2].headers, { Prefer: "return=representation" });
});

test("rejects missing user id and empty profile updates", async () => {
  const api = createProfileApi({ patch: async () => { throw new Error("should not run"); } });
  await assert.rejects(api.getCurrent(), TypeError);
  await assert.rejects(api.updateCurrent("u1", {}), TypeError);
});

test("encodes user id in PostgREST filter", async () => {
  let path;
  const api = createProfileApi({ get: async value => { path = value; return []; } });
  await api.getCurrent("user/id");
  assert.match(path, /id=eq\.user%2Fid/);
});
