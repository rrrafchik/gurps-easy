import test from "node:test";
import assert from "node:assert/strict";
import { createCampaignMembersRenderer } from "../src/campaign/campaign-members.mjs";

class FakeNode {
  constructor(tagName) { this.tagName = tagName; this.children = []; this.attributes = {}; this.listeners = {}; }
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

test("owner sees role and removal controls for non-owner members only", async () => {
  const previousDocument = globalThis.document;
  globalThis.document = { createElement: tagName => new FakeNode(tagName) };
  try {
    const root = new FakeNode("main");
    const render = createCampaignMembersRenderer({
      root,
      campaignApi: {
        listMembers: async () => [
          { user_id: "owner", role: "owner", profile: { display_name: "Владелец" } },
          { user_id: "gm", role: "gm", profile: { display_name: "Мастер" } },
          { user_id: "player", role: "player", profile: { display_name: "Игрок" } }
        ],
        hasPermission: async (id, permission) => ["campaign.roles.manage", "campaign.members.manage"].includes(permission)
      }
    });
    await render("campaign-1");
    const rows = root.children[0].children.filter(node => node.className === "member-row");
    assert.equal(rows[0].children.length, 2, "owner row has no self-management controls");
    for (const row of rows.slice(1)) {
      assert.equal(row.children[2].children.filter(node => node.tagName === "select").length, 1);
      assert.equal(row.children[2].children.filter(node => node.tagName === "button").length, 2);
    }
  } finally { globalThis.document = previousDocument; }
});

test("GM may remove player members but cannot change roles or remove owners and GMs", async () => {
  const previousDocument = globalThis.document;
  globalThis.document = { createElement: tagName => new FakeNode(tagName) };
  try {
    const root = new FakeNode("main");
    const render = createCampaignMembersRenderer({
      root,
      campaignApi: {
        listMembers: async () => [
          { user_id: "owner", role: "owner", profile: { display_name: "Владелец" } },
          { user_id: "gm", role: "gm", profile: { display_name: "Мастер" } },
          { user_id: "player", role: "player", profile: { display_name: "Игрок" } }
        ],
        hasPermission: async (id, permission) => permission === "campaign.members.manage"
      }
    });
    await render("campaign-1");
    const rows = root.children[0].children.filter(node => node.className === "member-row");
    assert.equal(rows[0].children.length, 2);
    assert.equal(rows[1].children.length, 2);
    assert.equal(rows[2].children[2].children.length, 1);
    assert.equal(rows[2].children[2].children[0].tagName, "button");
    assert.equal(rows[2].children[2].children[0].textContent, "Удалить");
  } finally { globalThis.document = previousDocument; }
});
