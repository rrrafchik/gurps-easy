import test from "node:test";
import assert from "node:assert/strict";
import { createCharacterListRenderer } from "../src/character/character-list.mjs";

class FakeNode {
  constructor(tagName) {
    this.tagName = tagName;
    this.children = [];
    this.attributes = {};
  }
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

test("character list keeps hidden identity masked for a player", async () => {
  const previousDocument = globalThis.document;
  globalThis.document = { createElement: tagName => new FakeNode(tagName) };
  try {
    const root = new FakeNode("main");
    const render = createCharacterListRenderer({
      root,
      session: { getUser: () => ({ id: "player-1" }) },
      campaignApi: { hasPermission: async () => false },
      characterApi: {
        list: async () => [{
          id: "character-2", owner_id: "player-2", name: "Персонаж · личность скрыта",
          concept: "", visible_sections: { general: false }, version: 3
        }]
      }
    });

    await render("campaign-1");

    assert.equal(root.querySelector(".campaign-list").children[0].children[0].textContent, "Персонаж · личность скрыта");
    assert.equal(root.querySelector(".campaign-list").children[0].children[1].textContent, "Общая информация скрыта владельцем");
  } finally {
    globalThis.document = previousDocument;
  }
});
