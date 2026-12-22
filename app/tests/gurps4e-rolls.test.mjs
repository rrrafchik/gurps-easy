import test from "node:test";
import assert from "node:assert/strict";
import { calculateRollTarget, evaluateBasicSuccess } from "../src/rules/gurps4e-rolls.mjs";

test("combines public and private modifiers without exposing private target", () => {
  assert.deepEqual(calculateRollTarget({ baseTarget: 12, publicModifier: -2, privateModifier: 1 }),
    { publicTarget: 10, effectiveTarget: 11 });
});

test("supports modifier boundaries and negative effective targets", () => {
  assert.deepEqual(calculateRollTarget({ baseTarget: 1, publicModifier: -30 }), { publicTarget: -29, effectiveTarget: -29 });
  assert.deepEqual(calculateRollTarget({ baseTarget: 30, publicModifier: 30 }), { publicTarget: 60, effectiveTarget: 60 });
});

test("rejects malformed targets and modifiers", () => {
  for (const baseTarget of [0, 31, 12.5, "12", NaN]) assert.throws(() => calculateRollTarget({ baseTarget }), /целое|Базовая цель/);
  assert.throws(() => calculateRollTarget({ baseTarget: 12, publicModifier: 31 }), RangeError);
});

test("ordinary success is roll less than or equal to effective target", () => {
  assert.deepEqual(evaluateBasicSuccess(10, 10), { success: true, margin: 0 });
  assert.deepEqual(evaluateBasicSuccess(3, 10), { success: true, margin: 7 });
  assert.deepEqual(evaluateBasicSuccess(18, 17), { success: false, margin: -1 });
  assert.deepEqual(evaluateBasicSuccess(18, 2), { success: false, margin: -16 });
});

test("rejects physical totals outside 3d6 range", () => {
  for (const total of [2, 19, 3.5, "12"]) assert.throws(() => evaluateBasicSuccess(total, 12));
});
