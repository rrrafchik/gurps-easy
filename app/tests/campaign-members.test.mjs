import test from "node:test";
import assert from "node:assert/strict";
import { createCampaignMembersRenderer } from "../src/campaign/campaign-members.mjs";

class FakeNode {
  constructor(tagName) { this.tagName = tagName; this.children = []; this.attributes = {}; }
  get lastChild() { return this.children.at(-1); }
  append(...nodes) { this.children.push(...nodes); }
  prepend(node) { this.children.unshift(node); }
  replaceChildren(...nodes) { this.children = nodes; }
  setAttribute(name, value) { this.attributes[name] = value; }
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

test("campaign members hides management controls when permissions are absent", async () => {
  const previousDocument = globalThis.document;
  globalThis.document = { createElement: tagName => new FakeNode(tagName) };
  try {
    const root = new FakeNode("main");
    const render = createCampaignMembersRenderer({
      root,
      campaignApi: {
        listMembers: async () => [
          { user_id: "owner", role: "owner", profile: { display_name: "Владелец" } },
          { user_id: "player", role: "player", profile: { display_name: "Игрок" } }
        ],
        hasPermission: async () => false
      }
    });
    await render("campaign-1");
    assert.equal(root.querySelector(".member-row").children[0].textContent, "Владелец");
    const rows = root.children[0].children.filter(node => node.className === "member-row");
    assert.equal(rows.length, 2);
    assert.equal(rows[1].children.length, 2);
  } finally { globalThis.document = previousDocument; }
});

test("campaign members shows empty state", async () => {
  const previousDocument = globalThis.document;
  globalThis.document = { createElement: tagName => new FakeNode(tagName) };
  try {
    const root = new FakeNode("main");
    const render = createCampaignMembersRenderer({ root, campaignApi: { listMembers: async () => [], hasPermission: async () => false } });
    await render("campaign-1");
    assert.equal(root.children[0].lastChild.textContent, "Участников пока нет.");
  } finally { globalThis.document = previousDocument; }
});
