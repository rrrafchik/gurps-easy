import test from "node:test";
import assert from "node:assert/strict";
import { createAuthApi, PKCE_VERIFIER_KEY } from "../src/api/auth-api.mjs";

function fakeHttp() {
  const calls = [];
  return {
    calls,
    request: async (path, options) => {
      calls.push({ path, options });
      return { access_token: "access-from-code", refresh_token: "refresh" };
    }
  };
}

function fakeStorage() {
  const values = new Map();
  return {
    values,
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key)
  };
}

const fakeCrypto = {
  getRandomValues(bytes) { bytes.fill(7); return bytes; },
  subtle: { digest: async (_algorithm, data) => new Uint8Array(32).fill(new Uint8Array(data)[0]).buffer }
};

test("sign-in uses password grant and never forwards an existing bearer token", async () => {
  const http = fakeHttp();
  const api = createAuthApi(http);
  await api.signIn({ email: " player@example.com ", password: "secret" });
  assert.equal(http.calls[0].path, "/auth/v1/token?grant_type=password");
  assert.deepEqual(http.calls[0].options.body, { email: "player@example.com", password: "secret" });
  assert.equal(http.calls[0].options.auth, false);
});

test("sign-up sends display name as user metadata", async () => {
  const http = fakeHttp();
  await createAuthApi(http).signUp({ email: "a@b.test", password: "secret", displayName: "Игрок" });
  assert.deepEqual(http.calls[0].options.body, {
    email: "a@b.test", password: "secret", data: { display_name: "Игрок" }
  });
});

test("refresh, logout and password recovery use expected endpoints", async () => {
  const http = fakeHttp();
  const storage = fakeStorage();
  const api = createAuthApi(http, { storage, cryptoImpl: fakeCrypto });
  await api.refresh("refresh");
  await api.signOut("access");
  await api.recoverPassword("a@b.test", "http://localhost/reset");
  assert.equal(http.calls[0].path, "/auth/v1/token?grant_type=refresh_token");
  assert.deepEqual(http.calls[0].options.body, { refresh_token: "refresh" });
  assert.equal(http.calls[1].options.headers.Authorization, "Bearer access");
  assert.equal(http.calls[2].path, "/auth/v1/recover?redirect_to=http%3A%2F%2Flocalhost%2Freset");
  assert.equal(http.calls[2].options.body.email, "a@b.test");
  assert.equal(http.calls[2].options.body.code_challenge_method, "s256");
  assert.ok(http.calls[2].options.body.code_challenge);
  assert.ok(storage.getItem(PKCE_VERIFIER_KEY));
});

test("recovery code exchange uses stored verifier and clears it after success", async () => {
  const http = fakeHttp();
  const storage = fakeStorage();
  storage.setItem(PKCE_VERIFIER_KEY, "stored-verifier");
  const api = createAuthApi(http, { storage, cryptoImpl: fakeCrypto });
  const result = await api.exchangeRecoveryCode("one-time-code");
  assert.equal(http.calls[0].path, "/auth/v1/token?grant_type=pkce");
  assert.deepEqual(http.calls[0].options.body, {
    auth_code: "one-time-code", code_verifier: "stored-verifier"
  });
  assert.equal(result.access_token, "access-from-code");
  assert.equal(storage.getItem(PKCE_VERIFIER_KEY), null);
});

test("password update requires explicit access token", async () => {
  const http = fakeHttp();
  await createAuthApi(http).updatePassword("access", "new-password");
  assert.equal(http.calls[0].path, "/auth/v1/user");
  assert.equal(http.calls[0].options.method, "PUT");
  assert.equal(http.calls[0].options.headers.Authorization, "Bearer access");
});

test("password update sends recovery access token as bearer authorization", async () => {
  const http = fakeHttp();
  await createAuthApi(http).updatePassword("recovery-access", "new-password-123");
  assert.equal(http.calls[0].path, "/auth/v1/user");
  assert.equal(http.calls[0].options.method, "PUT");
  assert.equal(http.calls[0].options.headers.Authorization, "Bearer recovery-access");
  assert.deepEqual(http.calls[0].options.body, { password: "new-password-123" });
});
