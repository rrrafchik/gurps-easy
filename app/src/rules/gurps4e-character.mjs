/**
 * GURPS Fourth Edition — character arithmetic.
 *
 * Pure functions only: no DOM, network, database, or UI dependencies.
 * Rule references are recorded in docs/architecture/GE-017-rules-engine.md.
 */

const ATTRIBUTE_COSTS = Object.freeze({ st: 10, dx: 20, iq: 20, ht: 10 });
const SECONDARY_COSTS = Object.freeze({
  hp: 2,
  will: 5,
  per: 5,
  fp: 3,
  basicSpeed: 5,
  basicMove: 5
});

function assertFiniteNumber(value, label) {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new TypeError(`${label} must be a finite number.`);
  }
}

function assertInteger(value, label) {
  assertFiniteNumber(value, label);
  if (!Number.isInteger(value)) throw new TypeError(`${label} must be an integer.`);
}

function assertAttributeSet(attributes) {
  if (!attributes || typeof attributes !== "object" || Array.isArray(attributes)) {
    throw new TypeError("attributes must be an object.");
  }
  for (const key of Object.keys(ATTRIBUTE_COSTS)) {
    assertInteger(attributes[key], key.toUpperCase());
  }
}

/**
 * Point cost relative to attribute 10.
 * ST/HT: 10 points per level; DX/IQ: 20 points per level.
 */
export function calculateAttributePointCost(attributes) {
  assertAttributeSet(attributes);
  return Object.entries(ATTRIBUTE_COSTS).reduce(
    (total, [key, rate]) => total + (attributes[key] - 10) * rate,
    0
  );
}

/** Marginal CP price for one purchased level of a primary attribute. */
export function calculateAttributeIncreaseCost(key) {
  if (!Object.hasOwn(ATTRIBUTE_COSTS, key)) {
    throw new TypeError(`Unknown primary attribute: ${key}`);
  }
  return ATTRIBUTE_COSTS[key];
}

/**
 * Calculates secondary characteristics from ST/DX/IQ/HT.
 * Optional adjustments represent purchased levels; no trait automation is implied.
 *
 * Basic Lift is returned as an exact numeric value in pounds. Display rounding
 * is deliberately kept out of the rules layer.
 */
export function calculateSecondaryCharacteristics(attributes, adjustments = {}) {
  assertAttributeSet(attributes);
  if (!adjustments || typeof adjustments !== "object" || Array.isArray(adjustments)) {
    throw new TypeError("adjustments must be an object.");
  }

  const allowed = Object.keys(SECONDARY_COSTS);
  for (const key of Object.keys(adjustments)) {
    if (!allowed.includes(key)) throw new TypeError(`Unknown secondary adjustment: ${key}`);
    assertFiniteNumber(adjustments[key], `${key} adjustment`);
    if (key === "basicSpeed") {
      if (!Number.isInteger(adjustments[key] / 0.25)) {
        throw new RangeError("basicSpeed adjustment must use 0.25 increments.");
      }
    } else {
      assertInteger(adjustments[key], `${key} adjustment`);
    }
  }

  const st = attributes.st;
  const dx = attributes.dx;
  const iq = attributes.iq;
  const ht = attributes.ht;
  const hp = st + (adjustments.hp || 0);
  const will = iq + (adjustments.will || 0);
  const per = iq + (adjustments.per || 0);
  const fp = ht + (adjustments.fp || 0);
  const basicSpeed = (ht + dx) / 4 + (adjustments.basicSpeed || 0);
  const basicMove = Math.floor(basicSpeed) + (adjustments.basicMove || 0);

  return Object.freeze({
    hp,
    will,
    per,
    fp,
    basicSpeed,
    basicMove,
    dodge: Math.floor(basicSpeed + 3),
    basicLift: roundBasicLift((st * st) / 5)
  });
}

/**
 * Point cost for explicitly purchased secondary-characteristic adjustments.
 * Basic Speed is adjusted in 0.25 increments; all other adjustments are integer levels.
 */
export function calculateSecondaryAdjustmentPointCost(adjustments = {}) {
  if (!adjustments || typeof adjustments !== "object" || Array.isArray(adjustments)) {
    throw new TypeError("adjustments must be an object.");
  }
  let total = 0;
  for (const [key, value] of Object.entries(adjustments)) {
    if (!Object.hasOwn(SECONDARY_COSTS, key)) throw new TypeError(`Unknown secondary adjustment: ${key}`);
    assertFiniteNumber(value, `${key} adjustment`);
    if (key === "basicSpeed") {
      const quarterSteps = value / 0.25;
      if (!Number.isInteger(quarterSteps)) {
        throw new RangeError("basicSpeed adjustment must use 0.25 increments.");
      }
      total += quarterSteps * SECONDARY_COSTS[key];
    } else {
      assertInteger(value, `${key} adjustment`);
      total += value * SECONDARY_COSTS[key];
    }
  }
  return total;
}


const DAMAGE_TABLE = Object.freeze({
  1: ["1d-6", "1d-5"], 2: ["1d-6", "1d-5"],
  3: ["1d-5", "1d-4"], 4: ["1d-5", "1d-4"],
  5: ["1d-4", "1d-3"], 6: ["1d-4", "1d-3"],
  7: ["1d-3", "1d-2"], 8: ["1d-3", "1d-2"],
  9: ["1d-2", "1d-1"], 10: ["1d-2", "1d"],
  11: ["1d-1", "1d+1"], 12: ["1d-1", "1d+2"],
  13: ["1d", "2d-1"], 14: ["1d", "2d"],
  15: ["1d+1", "2d+1"], 16: ["1d+1", "2d+2"],
  17: ["1d+2", "3d-1"], 18: ["1d+2", "3d"],
  19: ["2d-1", "3d+1"], 20: ["2d-1", "3d+2"],
  21: ["2d", "4d-1"], 22: ["2d", "4d"],
  23: ["2d+1", "4d+1"], 24: ["2d+1", "4d+2"],
  25: ["2d+2", "5d-1"], 26: ["2d+2", "5d"],
  27: ["3d-1", "5d+1"], 28: ["3d-1", "5d+1"],
  29: ["3d", "5d+2"], 30: ["3d", "5d+2"],
  31: ["3d+1", "6d-1"], 32: ["3d+1", "6d-1"],
  33: ["3d+2", "6d"], 34: ["3d+2", "6d"],
  35: ["4d-1", "6d+1"], 36: ["4d-1", "6d+1"],
  37: ["4d", "6d+2"], 38: ["4d", "6d+2"],
  39: ["4d+1", "7d-1"], 40: ["4d+1", "7d-1"],
  45: ["5d", "7d+1"], 50: ["5d+2", "8d-1"],
  55: ["6d", "8d+1"], 60: ["7d-1", "9d"],
  65: ["7d+1", "9d+2"], 70: ["8d", "10d"],
  75: ["8d+2", "10d+2"], 80: ["9d", "11d"],
  85: ["9d+2", "11d+2"], 90: ["10d", "12d"],
  95: ["10d+2", "12d+2"], 100: ["11d", "13d"]
});

function roundBasicLift(value) {
  return value >= 10 ? Math.floor(value + 0.5) : Math.floor(value * 10 + 0.5) / 10;
}

function addDice(expression, extraDice) {
  const match = /^(\d+)d([+-]\d+)?$/.exec(expression);
  if (!match) throw new Error("Invalid internal damage table entry.");
  return `${Number(match[1]) + extraDice}d${match[2] || ""}`;
}

/**
 * Basic thrust/swing damage from Basic Set: Characters, p. 16.
 * Between listed high-ST rows, use the lower listed five-point band.
 * Above ST 100, add 1d to both values per full 10 ST.
 */
export function calculateBasicDamage(st) {
  assertInteger(st, "ST");
  if (st < 1) throw new RangeError("ST must be at least 1.");
  const extraDice = Math.floor(Math.max(0, st - 100) / 10);
  const lookup = st > 100 ? 100 : st > 40 ? Math.floor(st / 5) * 5 : st;
  const row = DAMAGE_TABLE[lookup];
  if (!row) throw new RangeError("No damage table entry for this ST.");
  return Object.freeze({
    thrust: addDice(row[0], extraDice),
    swing: addDice(row[1], extraDice)
  });
}

/**
 * Sum explicitly recorded equipment weights (pounds).
 * Missing weight is not treated as zero: callers must not show a definitive
 * encumbrance result while any carried item has unknown weight.
 */
export function summarizeEquipmentWeight(entries) {
  if (!Array.isArray(entries)) throw new TypeError("equipment must be an array.");
  let totalWeight = 0;
  let stowedWeight = 0;
  let itemsWithoutWeight = 0;
  let carriedItems = 0;
  let stowedItems = 0;
  for (const [index, item] of entries.entries()) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new TypeError(`equipment item ${index + 1} must be an object.`);
    }
    if (item.carried !== undefined && typeof item.carried !== "boolean") {
      throw new TypeError(`equipment item ${index + 1} carried must be boolean.`);
    }
    const carried = item.carried !== false;
    if (carried) carriedItems += 1;
    else stowedItems += 1;
    if (item.weight === undefined || item.weight === null || item.weight === "") {
      if (carried) itemsWithoutWeight += 1;
      continue;
    }
    assertFiniteNumber(item.weight, `equipment item ${index + 1} weight`);
    if (item.weight < 0) throw new RangeError(`equipment item ${index + 1} weight cannot be negative.`);
    if (carried) totalWeight += item.weight;
    else stowedWeight += item.weight;
  }
  return Object.freeze({
    totalWeight, stowedWeight, itemsWithoutWeight, carriedItems, stowedItems,
    isComplete: itemsWithoutWeight === 0
  });
}
/**
 * Encumbrance from Basic Set: Characters, p. 17.
 * carriedWeight is in pounds; movement and Dodge are floored and cannot fall below 1.
 */
export function calculateEncumbrance({ basicLift, carriedWeight, basicMove, dodge }) {
  for (const [value, label] of [
    [basicLift, "basicLift"], [carriedWeight, "carriedWeight"],
    [basicMove, "basicMove"], [dodge, "dodge"]
  ]) assertFiniteNumber(value, label);
  if (basicLift <= 0) throw new RangeError("basicLift must be greater than zero.");
  if (carriedWeight < 0) throw new RangeError("carriedWeight cannot be negative.");
  if (!Number.isInteger(basicMove) || !Number.isInteger(dodge)) {
    throw new TypeError("basicMove and dodge must be integers.");
  }
  const limits = [1, 2, 3, 6, 10].map(multiplier => basicLift * multiplier);
  const level = limits.findIndex(limit => carriedWeight <= limit);
  if (level === -1) {
    return Object.freeze({ level: 4, name: "extra-heavy", move: 1, dodge: 1, withinMaximum: false });
  }
  const moveMultiplier = [1, 0.8, 0.6, 0.4, 0.2][level];
  return Object.freeze({
    level,
    name: ["none", "light", "medium", "heavy", "extra-heavy"][level],
    move: Math.max(1, Math.floor(basicMove * moveMultiplier)),
    dodge: Math.max(1, dodge - level),
    withinMaximum: true
  });
}


/**
 * GURPS 4e skill point progression (Basic Set: Characters, p. 170).
 * The first CP buys the minimum trained level for the selected difficulty;
 * each next level costs 1, 2, 4, then 4 CP per additional level.
 * The controlling attribute and difficulty determine the resulting level.
 */
const SKILL_DIFFICULTY_BASE = Object.freeze({
  easy: 0,
  average: -1,
  hard: -2,
  very_hard: -3
});
const SKILL_ATTRIBUTES = Object.freeze(["st", "dx", "iq", "ht", "will", "per"]);

export function calculateSkillPointCost(difficulty, relativeLevel) {
  if (!Object.hasOwn(SKILL_DIFFICULTY_BASE, difficulty)) {
    throw new TypeError("Unknown GURPS skill difficulty.");
  }
  assertInteger(relativeLevel, "relativeLevel");
  const offset = relativeLevel - SKILL_DIFFICULTY_BASE[difficulty];
  if (offset < 0) throw new RangeError("Relative skill level is below the one-point training level.");
  if (offset === 0) return 1;
  if (offset === 1) return 2;
  if (offset === 2) return 4;
  if (offset === 3) return 8;
  return 8 + (offset - 3) * 4;
}

export function calculateSkillRelativeLevel(difficulty, points) {
  if (!Object.hasOwn(SKILL_DIFFICULTY_BASE, difficulty)) {
    throw new TypeError("Unknown GURPS skill difficulty.");
  }
  assertInteger(points, "skill points");
  if (points < 0) throw new RangeError("Skill points cannot be negative.");
  if (points === 0) return null;
  let offset;
  if (points === 1) offset = 0;
  else if (points === 2) offset = 1;
  else if (points === 4) offset = 2;
  else if (points >= 8 && (points - 8) % 4 === 0) offset = 3 + (points - 8) / 4;
  else throw new RangeError("Skill points must follow the GURPS skill cost progression.");
  return SKILL_DIFFICULTY_BASE[difficulty] + offset;
}

export function calculateSkillLevel(attributes, attribute, difficulty, points, secondaryAdjustments = {}) {
  assertAttributeSet(attributes);
  if (!SKILL_ATTRIBUTES.includes(attribute)) throw new TypeError("Unknown skill controlling attribute.");
  const relativeLevel = calculateSkillRelativeLevel(difficulty, points);
  if (relativeLevel === null) return null;
  const controllingValue = attribute === "will" || attribute === "per"
    ? calculateSecondaryCharacteristics(attributes, secondaryAdjustments)[attribute]
    : attributes[attribute];
  return Object.freeze({
    attribute,
    difficulty,
    points,
    relativeLevel,
    level: controllingValue + relativeLevel
  });
}

export function calculateNextSkillPoints(points, direction) {
  assertInteger(points, "skill points");
  if (points < 0 || ![-1, 1].includes(direction)) throw new RangeError("Invalid skill point adjustment.");
  if (direction === 1) {
    if (points === 0) return 1;
    if (points === 1) return 2;
    if (points === 2) return 4;
    if (points === 4) return 8;
    if (points >= 8 && (points - 8) % 4 === 0) return points + 4;
  } else {
    if (points === 1) return 0;
    if (points === 2) return 1;
    if (points === 4) return 2;
    if (points === 8) return 4;
    if (points >= 12 && (points - 8) % 4 === 0) return points - 4;
  }
  throw new RangeError("Skill points must follow the GURPS skill cost progression.");
}


/**
 * GURPS 4e advantage cost with enhancements and limitations.
 * Basic Set: Characters, p. 101. The combined limitation total may not
 * exceed -80%; the GM-defined catalog supplies the individual modifiers.
 */
export function calculateModifiedTraitCost(baseCost, level, netModifierPercent) {
  assertInteger(baseCost, "baseCost");
  assertInteger(level, "level");
  assertInteger(netModifierPercent, "netModifierPercent");
  if (baseCost < 1 || baseCost > 1000) throw new RangeError("baseCost must be between 1 and 1000 CP.");
  if (level < 0 || level > 100) throw new RangeError("level must be between 0 and 100.");
  if (netModifierPercent < -80 || netModifierPercent > 1000) {
    throw new RangeError("Net trait modifier must be between -80% and +1000%.");
  }
  return Math.ceil(baseCost * level * (100 + netModifierPercent) / 100);
}

/** Incremental CP required to move a leveled advantage from one level to the next. */
export function calculateModifiedTraitLevelCost(baseCost, currentLevel, nextLevel, netModifierPercent) {
  assertInteger(currentLevel, "currentLevel");
  assertInteger(nextLevel, "nextLevel");
  if (nextLevel !== currentLevel + 1) {
    throw new RangeError("Trait level purchases must increase exactly one level.");
  }
  return calculateModifiedTraitCost(baseCost, nextLevel, netModifierPercent)
    - calculateModifiedTraitCost(baseCost, currentLevel, netModifierPercent);
}
