import test from "node:test";
import assert from "node:assert/strict";
import { createAuthViews } from "../src/auth/auth-views.mjs";

class FakeNode {
  constructor(tagName) { this.tagName = tagName; this.children = []; this.attributes = {}; this.listeners = {}; this.value = ""; }
  get lastChild() { return this.children.at(-1); }
  append(...nodes) { this.children.push(...nodes); }
  prepend(node) { this.children.unshift(node); }
  replaceChildren(...nodes) { this.children = nodes; }
  setAttribute(name, value) { this.attributes[name] = value; }
  addEventListener(name, callback) { this.listeners[name] = callback; }
  querySelector(selector) {
    const className = selector.split(".").at(-1);
    for (const child of this.children) {
      if (child.className?.split(" ").includes(className)) return child;
      const nested = child.querySelector?.(selector);
      if (nested) return nested;
    }
    return null;
  }
}

test("login view signs in and routes to campaigns", async () => {
  const previousDocument = globalThis.document;
  globalThis.document = { createElement: tagName => new FakeNode(tagName) };
  try {
    const root = new FakeNode("main");
    const calls = [];
    const views = createAuthViews({
      root,
      getRouter: () => ({ navigate: path => calls.push(["navigate", path]) }),
      session: { signIn: async credentials => calls.push(["signIn", credentials]) },
      authApi: {}
    });
    views.renderAuth("login");
    const form = root.lastChild.children.find(node => node.tagName === "form");
    form.children[0].children[1].value = "user@example.test";
    form.children[1].children[1].value = "test-password";
    await form.listeners.submit({ preventDefault() {} });
    assert.deepEqual(calls, [
      ["signIn", { email: "user@example.test", password: "test-password" }],
      ["navigate", "/"]
    ]);
  } finally { globalThis.document = previousDocument; }
});

test("password reset view rejects missing recovery tokens", () => {
  const previousDocument = globalThis.document;
  globalThis.document = { createElement: tagName => new FakeNode(tagName) };
  try {
    const root = new FakeNode("main");
    const views = createAuthViews({ root, getRouter: () => ({ navigate() {} }), session: {}, authApi: {} });
    views.renderPasswordReset();
    assert.equal(root.querySelector(".form-notice").textContent, "Ссылка восстановления не содержит действительного токена. Запросите новое письмо.");
  } finally { globalThis.document = previousDocument; }
});
