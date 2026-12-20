import test from "node:test";
import assert from "node:assert/strict";
import { createCampaignHomeRenderer } from "../src/campaign/campaign-home.mjs";

class FakeNode {
  constructor(tagName) { this.tagName = tagName; this.children = []; this.attributes = {}; }
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; }
  setAttribute(name, value) { this.attributes[name] = value; }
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

function setup(list) {
  const previousDocument = globalThis.document;
  globalThis.document = { createElement: tagName => new FakeNode(tagName) };
  const root = new FakeNode("main");
  const render = createCampaignHomeRenderer({ root, campaignApi: { list } });
  return { root, render, restore: () => { globalThis.document = previousDocument; } };
}

test("campaign home displays campaign cards and an active status", async () => {
  const { root, render, restore } = setup(async () => [
    { id: "campaign-1", title: "Тестовая кампания", summary: "Описание", status: "active" }
  ]);
  try {
    await render();
    const list = root.querySelector(".campaign-list");
    assert.equal(list.children.length, 1);
    assert.equal(list.children[0].children[0].textContent, "Тестовая кампания");
    assert.equal(list.children[0].children[2].textContent, "Активна");
    assert.equal(list.children[0].children[3].href, "#/campaigns/campaign-1");
  } finally { restore(); }
});

test("campaign home explains when the user has no campaigns", async () => {
  const { root, render, restore } = setup(async () => []);
  try {
    await render();
    assert.match(root.querySelector(".campaign-list").children[0].textContent, /Создайте первую/);
  } finally { restore(); }
});

test("campaign home shows a safe API error message", async () => {
  const { root, render, restore } = setup(async () => { throw { status: 403 }; });
  try {
    await render();
    assert.equal(root.querySelector(".campaign-list").children[0].textContent, "Недостаточно прав для этого действия.");
  } finally { restore(); }
});
