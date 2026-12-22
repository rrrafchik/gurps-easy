import test from "node:test";
import assert from "node:assert/strict";
import { createCampaignRoomNavigation } from "../src/campaign/campaign-room-nav.mjs";

class FakeNode {
  constructor(tagName) { this.tagName = tagName; this.children = []; this.attributes = {}; }
  append(...nodes) { this.children.push(...nodes); }
  setAttribute(name, value) { this.attributes[name] = value; }
}

test("room navigation preserves campaign context and marks current section", () => {
  const previousDocument = globalThis.document;
  globalThis.document = { createElement: tagName => new FakeNode(tagName) };
  try {
    const nav = createCampaignRoomNavigation("campaign-42", "characters");
    assert.equal(nav.attributes["aria-label"], "Разделы игровой комнаты");
    assert.equal(nav.children[0].href, "#/campaigns/campaign-42");
    assert.equal(nav.children[1].href, "#/campaigns/campaign-42/characters");
    assert.equal(nav.children[1].attributes["aria-current"], "page");
    assert.equal(nav.children[2].href, "#/campaigns/campaign-42/members");
    assert.equal(nav.children[4].href, "#/campaigns/campaign-42/materials");
  } finally { globalThis.document = previousDocument; }
});

test("future room sections are visibly disabled and not dead links", () => {
  const previousDocument = globalThis.document;
  globalThis.document = { createElement: tagName => new FakeNode(tagName) };
  try {
    const nav = createCampaignRoomNavigation("campaign-42");
    const pending = nav.children.filter(node => node.attributes["aria-disabled"] === "true");
    assert.deepEqual(pending.map(node => node.textContent), ["Броски"]);
    assert.ok(pending.every(node => !("href" in node)));
  } finally { globalThis.document = previousDocument; }
});
