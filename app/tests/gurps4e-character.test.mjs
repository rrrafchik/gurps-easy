import test from "node:test";
import assert from "node:assert/strict";
import {
  calculateAttributePointCost,
  calculateAttributeIncreaseCost,
  calculateSecondaryCharacteristics,
  calculateSecondaryAdjustmentPointCost,
  calculateBasicDamage,
  calculateEncumbrance,
  summarizeEquipmentWeight,
  calculateSkillPointCost,
  calculateSkillRelativeLevel,
  calculateSkillLevel,
  calculateNextSkillPoints,
  calculateModifiedTraitCost,
  calculateModifiedTraitLevelCost
} from "../src/rules/gurps4e-character.mjs";

const average = { st: 10, dx: 10, iq: 10, ht: 10 };

test("GURPS 4e attribute point costs use ST/HT 10 and DX/IQ 20 per level", () => {
  assert.equal(calculateAttributePointCost(average), 0);
  assert.equal(calculateAttributePointCost({ st: 11, dx: 11, iq: 9, ht: 9 }), 0);
  assert.equal(calculateAttributePointCost({ st: 8, dx: 12, iq: 10, ht: 10 }), 20);
  assert.equal(calculateAttributePointCost({ st: 10, dx: 10, iq: 10, ht: 12 }), 20);
});

test("primary attribute purchases cost 10 CP for ST/HT and 20 CP for DX/IQ", () => {
  assert.equal(calculateAttributeIncreaseCost("st"), 10);
  assert.equal(calculateAttributeIncreaseCost("ht"), 10);
  assert.equal(calculateAttributeIncreaseCost("dx"), 20);
  assert.equal(calculateAttributeIncreaseCost("iq"), 20);
  assert.throws(() => calculateAttributeIncreaseCost("will"), /Unknown primary attribute/);
  assert.throws(() => calculateAttributeIncreaseCost("__proto__"), /Unknown primary attribute/);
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
    basicSpeed: 5, basicMove: 5, dodge: 8, basicLift: 39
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

test("Basic Move floors after applying Basic Speed quarter-step adjustments", () => {
  const attributes = { st: 10, dx: 10, iq: 10, ht: 11 };
  assert.equal(calculateSecondaryCharacteristics(attributes, { basicSpeed: 0.25 }).basicMove, 5);
  assert.equal(calculateSecondaryCharacteristics(attributes, { basicSpeed: 0.5 }).basicMove, 5);
  assert.equal(calculateSecondaryCharacteristics(attributes, { basicSpeed: 0.75 }).basicMove, 6);
  assert.equal(calculateSecondaryCharacteristics(attributes, {
    basicSpeed: 0.75, basicMove: 1
  }).basicMove, 7);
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
  assert.throws(() => calculateSecondaryCharacteristics(average, { dodge: 1 }), /Unknown/);
  assert.throws(() => calculateSecondaryCharacteristics(average, { hp: 1.5 }), /integer/);
  assert.throws(() => calculateSecondaryAdjustmentPointCost({ basicSpeed: 0.1 }), /0.25/);
  assert.throws(() => calculateSecondaryAdjustmentPointCost({ hp: 1.5 }), /integer/);
  assert.throws(() => calculateSecondaryAdjustmentPointCost({ toString: 1 }), /Unknown/);
  assert.throws(() => calculateSecondaryAdjustmentPointCost({ constructor: 1 }), /Unknown/);
});


test("Basic Lift follows Basic Set display rounding", () => {
  assert.equal(calculateSecondaryCharacteristics({ st: 8, dx: 10, iq: 10, ht: 10 }).basicLift, 13);
  assert.equal(calculateSecondaryCharacteristics({ st: 3, dx: 10, iq: 10, ht: 10 }).basicLift, 1.8);
  assert.equal(calculateSecondaryCharacteristics({ st: 14, dx: 10, iq: 10, ht: 10 }).basicLift, 39);
});

test("Basic damage table includes low, ordinary, high and above-100 ST", () => {
  assert.deepEqual(calculateBasicDamage(1), { thrust: "1d-6", swing: "1d-5" });
  assert.deepEqual(calculateBasicDamage(10), { thrust: "1d-2", swing: "1d" });
  assert.deepEqual(calculateBasicDamage(13), { thrust: "1d", swing: "2d-1" });
  assert.deepEqual(calculateBasicDamage(42), { thrust: "4d+1", swing: "7d-1" });
  assert.deepEqual(calculateBasicDamage(100), { thrust: "11d", swing: "13d" });
  assert.deepEqual(calculateBasicDamage(109), { thrust: "11d", swing: "13d" });
  assert.deepEqual(calculateBasicDamage(110), { thrust: "12d", swing: "14d" });
  assert.throws(() => calculateBasicDamage(0), /at least 1/);
  assert.throws(() => calculateBasicDamage(10.5), /integer/);
});

test("Basic damage rows ST 1 through 20 match the publisher-hosted GURPS Lite 4e table", () => {
  const expected = [
    ["1d-6", "1d-5"], ["1d-6", "1d-5"], ["1d-5", "1d-4"], ["1d-5", "1d-4"],
    ["1d-4", "1d-3"], ["1d-4", "1d-3"], ["1d-3", "1d-2"], ["1d-3", "1d-2"],
    ["1d-2", "1d-1"], ["1d-2", "1d"], ["1d-1", "1d+1"], ["1d-1", "1d+2"],
    ["1d", "2d-1"], ["1d", "2d"], ["1d+1", "2d+1"], ["1d+1", "2d+2"],
    ["1d+2", "3d-1"], ["1d+2", "3d"], ["2d-1", "3d+1"], ["2d-1", "3d+2"]
  ];
  expected.forEach(([thrust, swing], index) => {
    assert.deepEqual(calculateBasicDamage(index + 1), { thrust, swing }, `ST ${index + 1}`);
  });
});

test("Basic damage matches every listed high-ST row and fills gaps from the lower row", () => {
  const rows = [
    [40, "4d+1", "7d-1"], [45, "5d", "7d+1"], [50, "5d+2", "8d-1"],
    [55, "6d", "8d+1"], [60, "7d-1", "9d"], [65, "7d+1", "9d+2"],
    [70, "8d", "10d"], [75, "8d+2", "10d+2"], [80, "9d", "11d"],
    [85, "9d+2", "11d+2"], [90, "10d", "12d"], [95, "10d+2", "12d+2"],
    [100, "11d", "13d"]
  ];
  rows.forEach(([rowSt, thrust, swing], index) => {
    const nextRowSt = rows[index + 1]?.[0] ?? rowSt + 1;
    for (let st = rowSt; st < nextRowSt; st += 1) {
      assert.deepEqual(calculateBasicDamage(st), { thrust, swing }, `ST ${st}`);
    }
  });
  for (const [st, thrust, swing] of [
    [101, "11d", "13d"], [109, "11d", "13d"], [110, "12d", "14d"],
    [119, "12d", "14d"], [120, "13d", "15d"]
  ]) assert.deepEqual(calculateBasicDamage(st), { thrust, swing }, `ST ${st}`);
});

test("encumbrance uses Basic Lift thresholds and applies move and Dodge penalties", () => {
  assert.deepEqual(calculateEncumbrance({
    basicLift: 20, carriedWeight: 20, basicMove: 5, dodge: 8
  }), { level: 0, name: "none", move: 5, dodge: 8, withinMaximum: true });
  assert.deepEqual(calculateEncumbrance({
    basicLift: 20, carriedWeight: 40, basicMove: 5, dodge: 8
  }), { level: 1, name: "light", move: 4, dodge: 7, withinMaximum: true });
  assert.deepEqual(calculateEncumbrance({
    basicLift: 20, carriedWeight: 60, basicMove: 5, dodge: 8
  }), { level: 2, name: "medium", move: 3, dodge: 6, withinMaximum: true });
  assert.deepEqual(calculateEncumbrance({
    basicLift: 20, carriedWeight: 200, basicMove: 5, dodge: 8
  }), { level: 4, name: "extra-heavy", move: 1, dodge: 4, withinMaximum: true });
  assert.deepEqual(calculateEncumbrance({
    basicLift: 20, carriedWeight: 201, basicMove: 5, dodge: 8
  }), { level: 4, name: "extra-heavy", move: 1, dodge: 1, withinMaximum: false });
  assert.throws(() => calculateEncumbrance({
    basicLift: 20, carriedWeight: -1, basicMove: 5, dodge: 8
  }), /negative/);
});

test("equipment weight aggregation distinguishes zero weight from missing weight", () => {
  assert.deepEqual(summarizeEquipmentWeight([]), {
    totalWeight: 0, stowedWeight: 0, itemsWithoutWeight: 0,
    carriedItems: 0, stowedItems: 0, isComplete: true
  });
  assert.deepEqual(summarizeEquipmentWeight([
    { name: "Меч", weight: 3.5 }, { name: "Ключ", weight: 0 }, { name: "Плащ" }
  ]), {
    totalWeight: 3.5, stowedWeight: 0, itemsWithoutWeight: 1,
    carriedItems: 3, stowedItems: 0, isComplete: false
  });
});

test("equipment weight aggregation rejects malformed and negative weights", () => {
  assert.throws(() => summarizeEquipmentWeight({}), /array/);
  assert.throws(() => summarizeEquipmentWeight([{ weight: -1 }]), /negative/);
  assert.throws(() => summarizeEquipmentWeight([{ weight: "2" }]), /finite number/);
});


test("stowed equipment is excluded from carried load and unknown stowed weight is harmless", () => {
  assert.deepEqual(summarizeEquipmentWeight([
    { name: "Меч", weight: 3, carried: true },
    { name: "Запасная броня", weight: 18, carried: false },
    { name: "Лагерный сундук", carried: false }
  ]), {
    totalWeight: 3, stowedWeight: 18, itemsWithoutWeight: 0,
    carriedItems: 1, stowedItems: 2, isComplete: true
  });
});

test("legacy equipment without carried flag remains carried for compatibility", () => {
  assert.deepEqual(summarizeEquipmentWeight([
    { name: "Старый меч", weight: 2 },
    { name: "Старый плащ" }
  ]), {
    totalWeight: 2, stowedWeight: 0, itemsWithoutWeight: 1,
    carriedItems: 2, stowedItems: 0, isComplete: false
  });
});

test("invalid carried flags are rejected", () => {
  assert.throws(() => summarizeEquipmentWeight([{ weight: 1, carried: "false" }]), /must be boolean/);
});


test("GURPS 4e skill point cost table maps all four difficulties to relative levels", () => {
  const cases = [
    ["easy", [0, 1, 2, 3, 4, 5], [1, 2, 4, 8, 12, 16]],
    ["average", [-1, 0, 1, 2, 3, 4], [1, 2, 4, 8, 12, 16]],
    ["hard", [-2, -1, 0, 1, 2, 3], [1, 2, 4, 8, 12, 16]],
    ["very_hard", [-3, -2, -1, 0, 1, 2], [1, 2, 4, 8, 12, 16]]
  ];
  for (const [difficulty, levels, costs] of cases) {
    levels.forEach((level, index) => {
      assert.equal(calculateSkillPointCost(difficulty, level), costs[index], `${difficulty} relative ${level}`);
    });
  }
});

test("skill levels derive from controlling attribute, difficulty and invested CP", () => {
  assert.deepEqual(calculateSkillLevel(average, "dx", "easy", 1), {
    attribute: "dx", difficulty: "easy", points: 1, relativeLevel: 0, level: 10
  });
  assert.equal(calculateSkillLevel(average, "iq", "average", 4).level, 11);
  assert.equal(calculateSkillLevel(average, "dx", "hard", 8).level, 11);
  assert.equal(calculateSkillLevel(average, "iq", "very_hard", 12).level, 11);
  assert.equal(calculateSkillLevel(average, "dx", "easy", 0), null);
});

test("skill point thresholds can be increased and decreased without fractional states", () => {
  const expected = [[0, 1], [1, 2], [2, 4], [4, 8], [8, 12], [12, 16]];
  for (const [current, next] of expected) {
    assert.equal(calculateNextSkillPoints(current, 1), next);
    if (current > 0) assert.equal(calculateNextSkillPoints(next, -1), current);
  }
  assert.equal(calculateNextSkillPoints(1, -1), 0);
});

test("skill rules reject unknown difficulties, attributes and invalid point totals", () => {
  assert.throws(() => calculateSkillPointCost("legendary", 0), /difficulty/);
  assert.throws(() => calculateSkillPointCost("easy", -2), /below/);
  assert.throws(() => calculateSkillRelativeLevel("hard", 3), /progression/);
  assert.equal(calculateSkillLevel(average, "will", "easy", 1).level, 10);
  assert.throws(() => calculateSkillLevel(average, "foo", "easy", 1), /attribute/);
  assert.equal(calculateSkillLevel(average, "per", "average", 4, { per: 2 }).level, 13);
  assert.throws(() => calculateNextSkillPoints(3, 1), /progression/);
  assert.throws(() => calculateNextSkillPoints(1.5, 1), /integer/);
});


test("GURPS 4e advantage modifiers calculate total cost with upward rounding", () => {
  assert.equal(calculateModifiedTraitCost(5, 1, 50), 8);
  assert.equal(calculateModifiedTraitCost(5, 2, 50), 15);
  assert.equal(calculateModifiedTraitCost(10, 1, -25), 8);
  assert.equal(calculateModifiedTraitCost(10, 1, -80), 2);
  assert.equal(calculateModifiedTraitCost(10, 0, 100), 0);
});

test("modified leveled advantage charges only the increase in total modified cost", () => {
  assert.equal(calculateModifiedTraitLevelCost(5, 0, 1, 50), 8);
  assert.equal(calculateModifiedTraitLevelCost(5, 1, 2, 50), 7);
  assert.equal(calculateModifiedTraitLevelCost(10, 1, 2, -25), 7);
});

test("modified trait cost rejects invalid bounds and non-integer inputs", () => {
  assert.throws(() => calculateModifiedTraitCost(0, 1, 0), /baseCost/);
  assert.throws(() => calculateModifiedTraitCost(1, -1, 0), /level/);
  assert.throws(() => calculateModifiedTraitCost(1, 1, -81), /modifier/);
  assert.throws(() => calculateModifiedTraitCost(1, 1, 10.5), /integer/);
  assert.throws(() => calculateModifiedTraitLevelCost(5, 1, 3, 0), /exactly one/);
});
