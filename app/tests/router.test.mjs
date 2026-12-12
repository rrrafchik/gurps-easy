import test from "node:test";
import assert from "node:assert/strict";
import { matchRoute } from "../src/core/router.mjs";

const routes = [
  { path: "/", name: "home" },
  { path: "/login", name: "login" },
  { path: "/campaigns/:id", name: "campaign" },
  { path: "/campaigns/:id/members", name: "members" }
];

test("matches static routes and normalizes trailing slash", () => {
  assert.equal(matchRoute("/login/", routes).name, "login");
});

test("matches parameterized routes and decodes path parameter", () => {
  const route = matchRoute("/campaigns/camp%201", routes);
  assert.equal(route.name, "campaign");
  assert.equal(route.params.id, "camp 1");
});

test("prefers the more specific route", () => {
  assert.equal(matchRoute("/campaigns/123/members", routes).name, "members");
});

test("returns a not-found route for unknown paths", () => {
  assert.equal(matchRoute("/missing", routes).name, "not-found");
});

test("does not match a partial path", () => {
  assert.equal(matchRoute("/campaigns/123/unknown", routes).name, "not-found");
});
