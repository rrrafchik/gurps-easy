import test from "node:test";
import assert from "node:assert/strict";
import { createProfileRenderer } from "../src/profile/profile-view.mjs";

class FakeNode {
  constructor(tagName) { this.tagName = tagName; this.children = []; this.attributes = {}; this.listeners = {}; this.value = ""; }
  get lastChild() { return this.children.at(-1); }
  append(...nodes) { this.children.push(...nodes); }
  prepend(node) { this.children.unshift(node); }
  replaceChildren(...nodes) { this.children = nodes; }
  setAttribute(name, value) { this.attributes[name] = value; }
  addEventListener(name, callback) { this.listeners[name] = callback; }
  remove() { this.removed = true; }
  querySelector(selector) {
    const className = selector.startsWith(".") ? selector.slice(1) : null;
    if (!className) return null;
    for (const child of this.children) {
      if (child.className?.split(" ").includes(className)) return child;
      const nested = child.querySelector?.(selector);
      if (nested) return nested;
    }
    return null;
  }
}

test("profile view loads the current user, saves edited fields, and reports success", async () => {
  const previousDocument = globalThis.document;
  globalThis.document = { createElement: tagName => new FakeNode(tagName) };
  try {
    const root = new FakeNode("main");
    const calls = [];
    const render = createProfileRenderer({
      root,
      session: { getUser: () => ({ id: "user-1", email: "user@example.test" }) },
      profileApi: {
        getCurrent: async id => { calls.push(["get", id]); return { display_name: "Имя", locale: "ru" }; },
        updateCurrent: async (id, patch) => calls.push(["update", id, patch])
      }
    });
    await render();
    const panel = root.children[0];
    const form = panel.children.find(node => node.tagName === "form");
    form.children[0].children[1].value = "Новое имя";
    form.children[1].children[1].value = "en";
    await form.listeners.submit({ preventDefault() {} });
    assert.deepEqual(calls, [
      ["get", "user-1"],
      ["update", "user-1", { displayName: "Новое имя", locale: "en" }]
    ]);
    assert.equal(panel.querySelector(".form-notice").textContent, "Профиль сохранён.");
  } finally { globalThis.document = previousDocument; }
});

test("profile view displays a safe error when profile loading fails", async () => {
  const previousDocument = globalThis.document;
  globalThis.document = { createElement: tagName => new FakeNode(tagName) };
  try {
    const root = new FakeNode("main");
    const render = createProfileRenderer({
      root,
      session: { getUser: () => ({ id: "user-1" }) },
      profileApi: { getCurrent: async () => { throw { status: 401 }; } }
    });
    await render();
    assert.equal(root.children[0].lastChild.textContent, "Сессия истекла. Войдите снова.");
  } finally { globalThis.document = previousDocument; }
});
