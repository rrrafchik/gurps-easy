import test from "node:test";
import assert from "node:assert/strict";
import { createCampaignJoinRenderer } from "../src/campaign/campaign-join.mjs";

class FakeNode {
  constructor(tagName) {
    this.tagName = tagName;
    this.children = [];
    this.attributes = {};
    this.listeners = {};
    this.value = "";
  }
  append(...nodes) { this.children.push(...nodes); }
  prepend(node) { this.children.unshift(node); }
  replaceChildren(...nodes) { this.children = nodes; }
  setAttribute(name, value) { this.attributes[name] = value; }
  addEventListener(name, callback) { this.listeners[name] = callback; }
  querySelector(selector) {
    const className = selector.startsWith(".") ? selector.slice(1) : null;
    if (className) {
      for (const child of this.children) {
        if (child.className?.split(" ").includes(className)) return child;
        const nested = child.querySelector?.(selector);
        if (nested) return nested;
      }
    }
    return null;
  }
}

function setup(redeemInvitation) {
  const previousDocument = globalThis.document;
  globalThis.document = { createElement: tagName => new FakeNode(tagName) };
  const root = new FakeNode("main");
  const navigations = [];
  const render = createCampaignJoinRenderer({
    root,
    getRouter: () => ({ navigate: path => navigations.push(path) }),
    campaignApi: { redeemInvitation }
  });
  render();
  return { root, navigations, restore: () => { globalThis.document = previousDocument; } };
}

test("campaign join redeems an invitation and navigates to its campaign", async () => {
  const calls = [];
  const { root, navigations, restore } = setup(async code => {
    calls.push(code);
    return [{ campaign_id: "campaign-1" }];
  });
  try {
    const panel = root.children[0];
    const form = panel.children.find(child => child.tagName === "form");
    const code = form.children[0].children[1];
    code.value = "abcdefghij";
    await form.listeners.submit({ preventDefault() {} });
    assert.deepEqual(calls, ["abcdefghij"]);
    assert.deepEqual(navigations, ["/campaigns/campaign-1"]);
    assert.equal(form.children[1].disabled, false);
  } finally { restore(); }
});

test("campaign join shows a safe message for invalid or expired invitation codes", async () => {
  const { root, navigations, restore } = setup(async () => { throw { code: "P0001" }; });
  try {
    const panel = root.children[0];
    const form = panel.children.find(child => child.tagName === "form");
    await form.listeners.submit({ preventDefault() {} });
    assert.equal(panel.querySelector(".form-notice").textContent, "Код приглашения не подходит, истёк или уже использован.");
    assert.deepEqual(navigations, []);
    assert.equal(form.children[1].disabled, false);
  } finally { restore(); }
});
