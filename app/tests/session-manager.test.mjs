import test from "node:test";
import assert from "node:assert/strict";
import { ApiError } from "../src/api/http-client.mjs";
import { createSessionManager, SESSION_STORAGE_KEY } from "../src/auth/session-manager.mjs";

function memoryStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key),
    has: key => values.has(key)
  };
}
const session = (suffix = "1", user = { id: "user-1" }) => ({
  access_token: "access-" + suffix,
  refresh_token: "refresh-" + suffix,
  expires_in: 3600,
  user
});

test("initializes without stored refresh token", async () => {
  const storage = memoryStorage();
  const manager = createSessionManager({ authApi: {}, storage });
  const result = await manager.initialize();
  assert.equal(result.authenticated, false);
  assert.equal(result.initialized, true);
});

test("restores session using refresh token and stores rotated token", async () => {
  const storage = memoryStorage({ [SESSION_STORAGE_KEY]: "refresh-old" });
  const manager = createSessionManager({
    storage,
    authApi: { refresh: async token => { assert.equal(token, "refresh-old"); return session("new"); } }
  });
  const result = await manager.initialize();
  assert.equal(result.accessToken, "access-new");
  assert.equal(storage.getItem(SESSION_STORAGE_KEY), "refresh-new");
});

test("parallel refresh requests share one network call", async () => {
  let calls = 0;
  let release;
  const wait = new Promise(resolve => { release = resolve; });
  const manager = createSessionManager({
    storage: memoryStorage(),
    authApi: {
      signIn: async () => session(),
      refresh: async () => { calls += 1; await wait; return session("2"); }
    }
  });
  await manager.signIn({ email: "a", password: "b" });
  const first = manager.refresh();
  const second = manager.refresh();
  release();
  await Promise.all([first, second]);
  assert.equal(calls, 1);
});

test("network failure preserves refresh token for a later retry", async () => {
  const storage = memoryStorage({ [SESSION_STORAGE_KEY]: "still-valid" });
  const manager = createSessionManager({
    storage,
    authApi: { refresh: async () => { throw new ApiError("offline", { code: "NETWORK_ERROR" }); } }
  });
  await assert.rejects(manager.initialize());
  assert.equal(storage.getItem(SESSION_STORAGE_KEY), "still-valid");
});

test("invalid refresh token clears session", async () => {
  const storage = memoryStorage({ [SESSION_STORAGE_KEY]: "invalid" });
  const manager = createSessionManager({
    storage,
    authApi: { refresh: async () => { throw new ApiError("invalid", { status: 400, code: "invalid_grant" }); } }
  });
  const result = await manager.initialize();
  assert.equal(result.authenticated, false);
  assert.equal(storage.has(SESSION_STORAGE_KEY), false);
});

test("logout clears local state even when server logout fails", async () => {
  const storage = memoryStorage();
  const manager = createSessionManager({
    storage,
    authApi: {
      signIn: async () => session(),
      signOut: async () => { throw new ApiError("offline", { code: "NETWORK_ERROR" }); }
    }
  });
  await manager.signIn({ email: "a", password: "b" });
  await assert.rejects(manager.signOut());
  assert.equal(manager.getSnapshot().authenticated, false);
  assert.equal(storage.has(SESSION_STORAGE_KEY), false);
});

test("does not refresh before the safety window expires", async () => {
  let time = 1_000_000;
  let calls = 0;
  const manager = createSessionManager({
    storage: memoryStorage(),
    now: () => time,
    authApi: {
      signIn: async () => session(),
      refresh: async () => { calls += 1; return session("2"); }
    }
  });
  await manager.signIn({ email: "a", password: "b" });
  assert.equal(await manager.getValidAccessToken(), "access-1");
  time += 3_580_001;
  assert.equal(await manager.getValidAccessToken(), "access-2");
  assert.equal(calls, 1);
});

test("retries one protected request after a 401 and refresh", async () => {
  let requests = 0;
  const manager = createSessionManager({
    storage: memoryStorage(),
    authApi: {
      signIn: async () => session(),
      refresh: async () => session("2")
    }
  });
  await manager.signIn({ email: "a", password: "b" });
  const result = await manager.requestWithAuth(async () => {
    requests += 1;
    if (requests === 1) throw new ApiError("expired", { status: 401 });
    return "ok";
  });
  assert.equal(result, "ok");
  assert.equal(requests, 2);
});
