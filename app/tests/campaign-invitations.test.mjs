import test from "node:test";
import assert from "node:assert/strict";
import { createCampaignInvitationsRenderer } from "../src/campaign/campaign-invitations.mjs";

class FakeNode {
  constructor(tagName) { this.tagName = tagName; this.children = []; this.attributes = {}; this.listeners = {}; }
  get lastChild() { return this.children.at(-1); }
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

test("campaign invitations denies the view when permission is missing", async () => {
  const previousDocument = globalThis.document;
  globalThis.document = { createElement: tagName => new FakeNode(tagName) };
  try {
    const root = new FakeNode("main");
    const checks = [];
    const render = createCampaignInvitationsRenderer({
      root,
      campaignApi: { hasPermission: async (id, permission) => { checks.push(permission); return false; } }
    });
    await render("campaign-1");
    assert.deepEqual(checks, ["invitation.view", "invitation.create", "invitation.revoke", "campaign.roles.manage"]);
    assert.equal(root.querySelector(".form-notice").textContent, "У вас нет доступа к приглашениям этой кампании.");
  } finally { globalThis.document = previousDocument; }
});

test("campaign invitations shows an empty list to an authorized viewer", async () => {
  const previousDocument = globalThis.document;
  globalThis.document = { createElement: tagName => new FakeNode(tagName) };
  try {
    const root = new FakeNode("main");
    const render = createCampaignInvitationsRenderer({
      root,
      campaignApi: { hasPermission: async (id, permission) => permission === "invitation.view", listInvitations: async () => [] }
    });
    await render("campaign-1");
    assert.equal(root.querySelector(".campaign-list").lastChild.textContent, "Приглашений пока нет.");
  } finally { globalThis.document = previousDocument; }
});
