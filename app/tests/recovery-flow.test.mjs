import test from "node:test";
import assert from "node:assert/strict";
import { parseRecoveryRedirect } from "../src/auth/recovery-flow.mjs";

test("parses a Supabase recovery token from the URL fragment", () => {
  const result = parseRecoveryRedirect("#access_token=abc123&token_type=bearer&type=recovery&expires_in=3600");
  assert.deepEqual(result, { type: "recovery", accessToken: "abc123", code: null, error: null });
});

test("parses a recovery callback from the full URL", () => {
  const result = parseRecoveryRedirect("http://127.0.0.1:5173/?access_token=abc123&type=recovery");
  assert.deepEqual(result, { type: "recovery", accessToken: "abc123", code: null, error: null });
});

test("parses PKCE recovery code from query callback", () => {
  const result = parseRecoveryRedirect("http://127.0.0.1:5173/?code=one-time-code");
  assert.deepEqual(result, { type: "recovery", accessToken: null, code: "one-time-code", error: null });
});

test("parses recovery parameters from a fragment attached to an application path", () => {
  const result = parseRecoveryRedirect("#/reset-password?access_token=abc123&type=recovery");
  assert.deepEqual(result, { type: "recovery", accessToken: "abc123", code: null, error: null });
});

test("parses a PKCE recovery code attached to the explicit reset-password hash route", () => {
  const result = parseRecoveryRedirect("http://127.0.0.1:5173/#/reset-password?code=one-time-code");
  assert.deepEqual(result, { type: "recovery", accessToken: null, code: "one-time-code", error: null });
});

test("recognizes recovery links with an error but no access token", () => {
  const result = parseRecoveryRedirect("#error=access_denied&error_description=Email+link+is+invalid&type=recovery");
  assert.equal(result.type, "recovery");
  assert.equal(result.accessToken, null);
  assert.equal(result.error, "Email link is invalid");
});

test("does not interpret ordinary application hash routes as auth callbacks", () => {
  assert.deepEqual(parseRecoveryRedirect("#/login"), { type: null, accessToken: null, code: null, error: null });
  assert.deepEqual(parseRecoveryRedirect("#/campaigns/123"), { type: null, accessToken: null, code: null, error: null });
});

test("ignores unrelated auth fragments", () => {
  assert.deepEqual(parseRecoveryRedirect("#access_token=abc&type=signup"), { type: null, accessToken: null, code: null, error: null });
});
