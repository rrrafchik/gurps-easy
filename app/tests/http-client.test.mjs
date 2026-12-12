import test from "node:test";
import assert from "node:assert/strict";
import { ApiError, createHttpClient } from "../src/api/http-client.mjs";

const response = (body, { status = 200, headers = { "content-type": "application/json" } } = {}) => ({
  ok: status >= 200 && status < 300,
  status,
  headers: new Headers(headers),
  text: async () => body === null ? "" : typeof body === "string" ? body : JSON.stringify(body)
});

test("adds public API key and bearer token and parses JSON", async () => {
  let captured;
  const client = createHttpClient({
    baseUrl: "http://localhost:54321/",
    apiKey: "public-key",
    getAccessToken: () => "access-token",
    fetchImpl: async (url, options) => {
      captured = { url, options };
      return response({ id: 7 });
    }
  });
  const result = await client.get("/rest/v1/profiles");
  assert.deepEqual(result, { id: 7 });
  assert.equal(captured.url, "http://localhost:54321/rest/v1/profiles");
  assert.equal(captured.options.headers.get("apikey"), "public-key");
  assert.equal(captured.options.headers.get("authorization"), "Bearer access-token");
});

test("does not add Authorization when there is no session", async () => {
  let capturedHeaders;
  const client = createHttpClient({
    baseUrl: "http://localhost:54321",
    apiKey: "public-key",
    fetchImpl: async (_url, options) => {
      capturedHeaders = options.headers;
      return response(null, { status: 204 });
    }
  });
  assert.equal(await client.delete("/rest/v1/items/1"), null);
  assert.equal(capturedHeaders.has("authorization"), false);
});

test("serializes object bodies as JSON", async () => {
  let captured;
  const client = createHttpClient({
    baseUrl: "http://localhost:54321",
    apiKey: "public-key",
    fetchImpl: async (_url, options) => {
      captured = options;
      return response({ ok: true });
    }
  });
  await client.post("/rest/v1/rpc/example", { p_value: 42 });
  assert.equal(captured.headers.get("content-type"), "application/json");
  assert.deepEqual(JSON.parse(captured.body), { p_value: 42 });
});

test("converts PostgREST errors to ApiError without losing code/status", async () => {
  const client = createHttpClient({
    baseUrl: "http://localhost:54321",
    apiKey: "public-key",
    fetchImpl: async () => response({ code: "42501", message: "permission denied", details: "private detail" }, { status: 403 })
  });
  await assert.rejects(client.get("/rest/v1/profiles"), error => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.status, 403);
    assert.equal(error.code, "42501");
    assert.equal(error.message, "permission denied");
    assert.equal(error.details, "private detail");
    return true;
  });
});

test("handles 204 and non-JSON successful responses", async () => {
  const client = createHttpClient({
    baseUrl: "http://localhost:54321",
    apiKey: "public-key",
    fetchImpl: async () => response("plain text")
  });
  assert.equal(await client.get("/health"), "plain text");
});

test("normalizes network errors", async () => {
  const client = createHttpClient({
    baseUrl: "http://localhost:54321",
    apiKey: "public-key",
    fetchImpl: async () => { throw new Error("offline"); }
  });
  await assert.rejects(client.get("/rest/v1/profiles"), error => {
    assert.equal(error.code, "NETWORK_ERROR");
    assert.equal(error.status, 0);
    return true;
  });
});

test("requires a base URL and public API key", () => {
  assert.throws(() => createHttpClient({ baseUrl: "", apiKey: "key" }), TypeError);
  assert.throws(() => createHttpClient({ baseUrl: "http://localhost", apiKey: "" }), TypeError);
});

test("normalizes request timeout", async () => {
  const client = createHttpClient({
    baseUrl: "http://localhost:54321",
    apiKey: "public-key",
    timeoutMs: 5,
    fetchImpl: (_url, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
    })
  });
  await assert.rejects(client.get("/slow"), error => {
    assert.equal(error.code, "TIMEOUT");
    return true;
  });
});

test("supports caller cancellation", async () => {
  const controller = new AbortController();
  const client = createHttpClient({
    baseUrl: "http://localhost:54321",
    apiKey: "public-key",
    timeoutMs: 0,
    fetchImpl: (_url, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
    })
  });
  const pending = client.get("/cancel", { signal: controller.signal });
  controller.abort();
  await assert.rejects(pending, error => {
    assert.equal(error.code, "REQUEST_ABORTED");
    return true;
  });
});
