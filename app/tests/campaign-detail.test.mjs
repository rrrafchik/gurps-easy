import test from "node:test";
import assert from "node:assert/strict";
import { createCampaignDetailRenderer } from "../src/campaign/campaign-detail.mjs";

class FakeNode {
  constructor(tagName) { this.tagName = tagName; this.children = []; this.attributes = {}; this.listeners = {}; this.dataset = {}; }
  get lastChild() { return this.children.at(-1); }
  append(...nodes) { this.children.push(...nodes); }
  prepend(node) { this.children.unshift(node); }
  replaceChildren(...nodes) { this.children = nodes; }
  setAttribute(name, value) { this.attributes[name] = value; }
  addEventListener(name, callback) { this.listeners[name] = callback; }
  querySelector(selector) {
    const className = selector.startsWith(".") ? selector.slice(1) : null;
    for (const child of this.children) {
      if ((className && child.className?.split(" ").includes(className)) || (!className && child.tagName === selector)) return child;
      const nested = child.querySelector?.(selector);
      if (nested) return nested;
    }
    return null;
  }
}

test("campaign detail shows base links and permission-gated invitation link", async () => {
  const previousDocument = globalThis.document;
  globalThis.document = { createElement: tagName => new FakeNode(tagName) };
  try {
    const root = new FakeNode("main");
    const permissions = [];
    const render = createCampaignDetailRenderer({
      root,
      getRouter: () => ({ navigate() {} }),
      campaignApi: {
        get: async id => ({ id, title: "Кампания", summary: "Кратко" }),
        hasPermission: async (id, permission) => { permissions.push(permission); return permission === "invitation.view"; }
      }
    });
    await render("campaign-1");
    assert.equal(root.querySelector("h1").textContent, "Кампания");
    assert.equal(root.querySelector(".lead").textContent, "Кратко");
    assert.deepEqual(permissions, ["campaign.edit", "campaign.archive", "invitation.view", "character.manage"]);
    assert.equal(root.querySelector(".campaign-room-nav").children.length, 6);
    assert.equal(root.querySelector(".campaign-room-nav").children[5].textContent, "Приглашения");
  } finally { globalThis.document = previousDocument; }
});

test("campaign detail reports missing or inaccessible campaigns", async () => {
  const previousDocument = globalThis.document;
  globalThis.document = { createElement: tagName => new FakeNode(tagName) };
  try {
    const root = new FakeNode("main");
    const render = createCampaignDetailRenderer({ root, getRouter: () => ({ navigate() {} }), campaignApi: { get: async () => null } });
    await render("missing");
    assert.equal(root.lastChild.lastChild.textContent, "Кампания не найдена или у вас нет доступа.");
  } finally { globalThis.document = previousDocument; }
});

test("GM may edit and view invitations but cannot archive the campaign", async () => {
  const previousDocument = globalThis.document;
  globalThis.document = { createElement: tagName => new FakeNode(tagName) };
  try {
    const root = new FakeNode("main");
    const render = createCampaignDetailRenderer({
      root,
      getRouter: () => ({ navigate() {} }),
      campaignApi: {
        get: async id => ({ id, title: "Кампания", summary: "Описание" }),
        hasPermission: async (id, permission) => permission !== "campaign.archive"
      }
    });
    await render("campaign-1");
    assert.equal(root.querySelector("form") !== null, true);
    assert.equal(root.querySelector("button").textContent, "Сохранить изменения");
    assert.equal(root.querySelector(".campaign-room-nav").children.length, 6);
  } finally { globalThis.document = previousDocument; }
});

test("owner may edit, archive, and open invitations", async () => {
  const previousDocument = globalThis.document;
  globalThis.document = { createElement: tagName => new FakeNode(tagName) };
  try {
    const root = new FakeNode("main");
    const render = createCampaignDetailRenderer({
      root,
      getRouter: () => ({ navigate() {} }),
      campaignApi: {
        get: async id => ({ id, title: "Кампания", summary: "Описание" }),
        hasPermission: async () => true
      }
    });
    await render("campaign-1");
    assert.equal(root.querySelector("form") !== null, true);
    assert.equal(root.querySelector("button").textContent, "Сохранить изменения");
    assert.equal(root.querySelector(".campaign-room-nav").children.length, 6);
    assert.equal(root.children[0].children.some(node => node.textContent === "Архивировать кампанию"), true);
  } finally { globalThis.document = previousDocument; }
});

test("player sees base navigation without edit, archive, or invitation controls", async () => {
  const previousDocument = globalThis.document;
  globalThis.document = { createElement: tagName => new FakeNode(tagName) };
  try {
    const root = new FakeNode("main");
    const render = createCampaignDetailRenderer({
      root,
      getRouter: () => ({ navigate() {} }),
      campaignApi: {
        get: async id => ({ id, title: "Кампания", summary: "Описание" }),
        hasPermission: async () => false
      }
    });
    await render("campaign-1");
    assert.equal(root.querySelector("form"), null);
    assert.equal(root.querySelector("button"), null);
    assert.equal(root.querySelector(".campaign-room-nav").children.length, 5);
  } finally { globalThis.document = previousDocument; }
});


test("campaign room lists sessions and exposes management controls only with permission", async () => {
  const previousDocument = globalThis.document;
  globalThis.document = { createElement: tagName => new FakeNode(tagName) };
  try {
    const root = new FakeNode("main");
    const calls = [];
    const render = createCampaignDetailRenderer({
      root,
      getRouter: () => ({ navigate() {} }),
      campaignApi: {
        get: async id => ({ id, title: "Кампания" }),
        hasPermission: async (id, permission) => permission === "character.manage"
      },
      sessionApi: {
        listCampaign: async id => { calls.push(["list", id]); return [{ id: "s1", title: "Сцена", status: "planned" }]; },
        create: async (id, title) => { calls.push(["create", id, title]); return { id: "s2" }; },
        transition: async (id, action) => { calls.push(["transition", id, action]); return { id, status: "active" }; }
      }
    });
    await render("campaign-1");
    assert.equal(root.querySelector(".campaign-room").querySelector("h2").textContent, "Игровая комната");
    assert.equal(root.querySelector(".campaign-room").querySelector("h3").textContent, "Сцена");
    assert.equal(root.querySelector(".campaign-room").querySelector("form") !== null, true);
    assert.deepEqual(calls, [["list", "campaign-1"]]);
  } finally { globalThis.document = previousDocument; }
});

test("player can view campaign sessions but receives no session management form", async () => {
  const previousDocument = globalThis.document;
  globalThis.document = { createElement: tagName => new FakeNode(tagName) };
  try {
    const root = new FakeNode("main");
    const render = createCampaignDetailRenderer({
      root,
      getRouter: () => ({ navigate() {} }),
      campaignApi: {
        get: async id => ({ id, title: "Кампания" }),
        hasPermission: async () => false
      },
      sessionApi: {
        listCampaign: async () => [{ id: "s1", title: "Сцена", status: "active" }]
      }
    });
    await render("campaign-1");
    assert.equal(root.querySelector(".campaign-room").querySelector("h3").textContent, "Сцена");
    assert.equal(root.querySelector(".campaign-room").querySelector("form"), null);
    assert.equal(root.querySelector(".campaign-room").querySelector("button"), null);
  } finally { globalThis.document = previousDocument; }
});


test("campaign room loads session journal only when expanded", async () => {
  const previousDocument = globalThis.document;
  globalThis.document = { createElement: tagName => new FakeNode(tagName) };
  try {
    const root = new FakeNode("main");
    let journalReads = 0;
    const render = createCampaignDetailRenderer({
      root,
      getRouter: () => ({ navigate() {} }),
      campaignApi: { get: async id => ({ id, title: "Кампания" }), hasPermission: async () => false },
      sessionApi: {
        listCampaign: async () => [{ id: "s1", title: "Сцена", status: "ended" }],
        listEvents: async () => { journalReads += 1; return [{ event_type: "character_state_changed", created_at: "2026-12-22T10:00:00Z", event_data: { secret: "not rendered" } }]; }
      }
    });
    await render("campaign-1");
    const journal = root.querySelector(".room-session-journal");
    assert.ok(journal);
    assert.equal(journalReads, 0);
    await journal.children[0].listeners.click();
    assert.equal(journalReads, 1);
    assert.equal(journal.querySelector(".room-journal-entry").children[0].textContent, "character_state_changed");
    assert.equal(JSON.stringify(journal).includes("not rendered"), false);
  } finally { globalThis.document = previousDocument; }
});
