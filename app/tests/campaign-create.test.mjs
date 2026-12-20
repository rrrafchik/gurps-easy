import test from "node:test";
import assert from "node:assert/strict";
import { createCampaignCreateRenderer } from "../src/campaign/campaign-create.mjs";

class FakeNode {
  constructor(tagName) { this.tagName = tagName; this.children = []; this.attributes = {}; this.listeners = {}; this.value = ""; }
  append(...nodes) { this.children.push(...nodes); }
  prepend(node) { this.children.unshift(node); }
  replaceChildren(...nodes) { this.children = nodes; }
  setAttribute(name, value) { this.attributes[name] = value; }
  addEventListener(name, callback) { this.listeners[name] = callback; }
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

test("campaign create submits entered fields and navigates to the created campaign", async () => {
  const previousDocument = globalThis.document;
  globalThis.document = { createElement: tagName => new FakeNode(tagName) };
  try {
    const root = new FakeNode("main");
    const calls = [];
    const render = createCampaignCreateRenderer({
      root,
      getRouter: () => ({ navigate: path => calls.push(["navigate", path]) }),
      campaignApi: { create: async data => { calls.push(["create", data]); return { id: "campaign-1" }; } }
    });
    render();
    const form = root.children[0].children.find(node => node.tagName === "form");
    form.children[0].children[1].value = "Кампания";
    form.children[1].children[1].value = "Кратко";
    form.children[2].children[1].value = "Подробно";
    await form.listeners.submit({ preventDefault() {} });
    assert.deepEqual(calls, [
      ["create", { title: "Кампания", summary: "Кратко", description: "Подробно" }],
      ["navigate", "/campaigns/campaign-1"]
    ]);
    assert.equal(form.children[3].disabled, false);
  } finally { globalThis.document = previousDocument; }
});
