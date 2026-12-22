import test from "node:test";
import assert from "node:assert/strict";
import { createInitialCharacterState, validateCharacterState } from "../src/state/character-state.mjs";

test("initial state copies GURPS default HP from ST and FP from HT", () => {
  assert.deepEqual(createInitialCharacterState({ attributes: { st: 13, dx: 10, iq: 10, ht: 11 } }), {
    currentHp: 13, currentFp: 11, bodyState: {}, conditions: []
  });
});

test("initial state rejects missing or non-integer base attributes", () => {
  assert.throws(() => createInitialCharacterState({ attributes: { st: 10, ht: 10.5 } }), TypeError);
  assert.throws(() => createInitialCharacterState({}), TypeError);
});

test("validates state envelope and preserves JSON extension data", () => {
  const state = { currentHp: -2, currentFp: 0, bodyState: { arm: { note: "傷" } }, conditions: [{ id: "c1", label: "усталость" }] };
  assert.deepEqual(validateCharacterState(state), state);
  assert.notEqual(validateCharacterState(state).bodyState, state.bodyState);
});

test("rejects malformed state envelope and values", () => {
  for (const state of [null, [], { currentHp: 1.5, currentFp: 2, bodyState: {}, conditions: [] },
    { currentHp: 1, currentFp: 2, bodyState: [], conditions: [] },
    { currentHp: 1, currentFp: 2, bodyState: {}, conditions: {} }]) {
    assert.throws(() => validateCharacterState(state), TypeError);
  }
});


test("only the character owner can edit current state", async () => {
  const { canEditCharacterState } = await import("../src/state/character-state.mjs");
  const character = { owner_id: "owner-1" };
  assert.equal(canEditCharacterState(character, { id: "owner-1" }), true);
  assert.equal(canEditCharacterState(character, { id: "gm-1" }), false);
  assert.equal(canEditCharacterState(character, null), false);
  assert.equal(canEditCharacterState(null, { id: "owner-1" }), false);
});

test("current HP and FP accept negative integers but reject blanks and fractions", async () => {
  const { parseCurrentStateValues } = await import("../src/state/character-state.mjs");
  assert.deepEqual(parseCurrentStateValues("-2", "7"), { currentHp: -2, currentFp: 7 });
  assert.throws(() => parseCurrentStateValues("", "7"), /Укажите текущие значения/);
  assert.throws(() => parseCurrentStateValues("7.5", "7"), /целыми числами/);
});
