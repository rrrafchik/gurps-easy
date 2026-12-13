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
    basicLift: (st * st) / 5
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
    if (!(key in SECONDARY_COSTS)) throw new TypeError(`Unknown secondary adjustment: ${key}`);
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
