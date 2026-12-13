import test from "node:test";
import assert from "node:assert/strict";
import {
  calculateAttributePointCost,
  calculateSecondaryCharacteristics,
  calculateSecondaryAdjustmentPointCost
} from "../src/rules/gurps4e-character.mjs";

const average = { st: 10, dx: 10, iq: 10, ht: 10 };

test("GURPS 4e attribute point costs use ST/HT 10 and DX/IQ 20 per level", () => {
  assert.equal(calculateAttributePointCost(average), 0);
  assert.equal(calculateAttributePointCost({ st: 11, dx: 11, iq: 9, ht: 9 }), 0);
  assert.equal(calculateAttributePointCost({ st: 8, dx: 12, iq: 10, ht: 10 }), 20);
  assert.equal(calculateAttributePointCost({ st: 10, dx: 10, iq: 10, ht: 12 }), 20);
});

test("secondary characteristics for an average character", () => {
  assert.deepEqual(calculateSecondaryCharacteristics(average), {
    hp: 10, will: 10, per: 10, fp: 10,
    basicSpeed: 5, basicMove: 5, dodge: 8, basicLift: 20
  });
});

test("secondary characteristics recalculate from changed basic attributes", () => {
  assert.deepEqual(calculateSecondaryCharacteristics({ st: 14, dx: 12, iq: 11, ht: 8 }), {
    hp: 14, will: 11, per: 11, fp: 8,
    basicSpeed: 5, basicMove: 5, dodge: 8, basicLift: 39.2
  });
});

test("purchased secondary adjustments change values independently of base attributes", () => {
  assert.deepEqual(calculateSecondaryCharacteristics(average, {
    hp: 2, will: -1, per: 1, fp: -2, basicSpeed: 0.25, basicMove: 1
  }), {
    hp: 12, will: 9, per: 11, fp: 8,
    basicSpeed: 5.25, basicMove: 6, dodge: 8, basicLift: 20
  });
});

test("secondary adjustment point costs use the GURPS 4e rates", () => {
  assert.equal(calculateSecondaryAdjustmentPointCost({
    hp: 2, will: -1, per: 1, fp: -2, basicSpeed: 0.25, basicMove: 1
  }), 8);
  assert.equal(calculateSecondaryAdjustmentPointCost({ basicSpeed: -0.5 }), -10);
});

test("rejects fractional basic attributes and non-finite values", () => {
  assert.throws(() => calculateAttributePointCost({ ...average, dx: 10.5 }), /integer/);
  assert.throws(() => calculateSecondaryCharacteristics({ ...average, ht: Infinity }), /finite number/);
});

test("rejects unknown adjustment fields and invalid Basic Speed increments", () => {
  assert.throws(() => calculateSecondaryCharacteristics(average, { dodge: 1 }), /Unknown/);\n  assert.throws(() => calculateSecondaryCharacteristics(average, { hp: 1.5 }), /integer/);
  assert.throws(() => calculateSecondaryAdjustmentPointCost({ basicSpeed: 0.1 }), /0.25/);
  assert.throws(() => calculateSecondaryAdjustmentPointCost({ hp: 1.5 }), /integer/);
});
