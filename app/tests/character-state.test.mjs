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
