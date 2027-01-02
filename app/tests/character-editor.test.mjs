import test from "node:test";
import assert from "node:assert/strict";
import { createCharacterEditorRenderer, getCharacterEditorReturnPath, getOrCreatePersistentIdempotencyKey, isGlobalTraitIncreaseDisabled } from "../src/character/character-editor.mjs";

test("character editor returns to the owning campaign overview", () => {
  assert.equal(getCharacterEditorReturnPath("campaign-123"), "/campaigns/campaign-123/characters");
  assert.equal(getCharacterEditorReturnPath("campaign/with spaces"), "/campaigns/campaign%2Fwith%20spaces/characters");
  assert.equal(getCharacterEditorReturnPath(null), "/");
});

class FakeNode {
  constructor(tagName) {
    this.tagName = tagName;
    this.children = [];
    this.attributes = {};
  }
  append(...nodes) { this.children.push(...nodes); }
  prepend(node) { this.children.unshift(node); }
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

test("character editor requires server permission before starting creation", async () => {
  const previousDocument = globalThis.document;
  globalThis.document = { createElement: tagName => new FakeNode(tagName) };
  try {
    const root = new FakeNode("main");
    const calls = [];
    const render = createCharacterEditorRenderer({
      root,
      getRouter: () => ({ navigate: path => calls.push(["navigate", path]) }),
      session: { getUser: () => ({ id: "player-1" }) },
      campaignApi: {
        get: async id => ({ id }),
        hasPermission: async (id, permission) => {
          calls.push(["permission", id, permission]);
          return false;
        }
      },
      characterApi: {
        create: async () => { calls.push(["create"]); throw new Error("must not create"); },
        get: async () => null,
        update: async () => null
      }
    });

    await render({ campaignId: "campaign-1" });

    assert.deepEqual(calls, [["permission", "campaign-1", "character.create"]]);
    assert.match(root.querySelector(".loading-state").textContent, /Не удалось выполнить/);
  } finally {
    globalThis.document = previousDocument;
  }
});


test("persistent CP award key is reused after an uncertain request", () => {
  const values = new Map();
  let generated = 0;
  const environment = {
    localStorage: {
      getItem: key => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, value)
    },
    crypto: { randomUUID: () => `operation-${++generated}` }
  };
  const first = getOrCreatePersistentIdempotencyKey("award-1", environment);
  const retry = getOrCreatePersistentIdempotencyKey("award-1", environment);
  assert.equal(first, "operation-1");
  assert.equal(retry, first);
  assert.equal(generated, 1);
});

test("CP award is not sent when persistent idempotency storage is unavailable", () => {
  const environment = {
    localStorage: {
      getItem: () => null,
      setItem: () => { throw new Error("storage blocked"); }
    },
    crypto: { randomUUID: () => "operation-1" }
  };
  assert.throws(
    () => getOrCreatePersistentIdempotencyKey("award-1", environment),
    /Начисление не отправлено/
  );
});


test("archived global traits cannot be increased, but can still be decreased", () => {
  const trait = { cost_mode: "per_level" };
  assert.equal(isGlobalTraitIncreaseDisabled(trait, { archived_at: "2026-12-31T00:00:00Z", max_level: 5 }, 2), true);
  assert.equal(isGlobalTraitIncreaseDisabled(trait, null, 2), true);
  assert.equal(isGlobalTraitIncreaseDisabled(trait, { archived_at: null, max_level: 5 }, 2), false);
  assert.equal(isGlobalTraitIncreaseDisabled(trait, { archived_at: null, max_level: 2 }, 2), true);
  assert.equal(isGlobalTraitIncreaseDisabled({ cost_mode: "fixed" }, { archived_at: null, max_level: 1 }, 1), true);
  assert.equal(isGlobalTraitIncreaseDisabled({ cost_mode: "per_level" }, { archived_at: null, max_level: null }, 1000), false);
});
