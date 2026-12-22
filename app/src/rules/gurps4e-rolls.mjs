/**
 * GURPS 4e success-check arithmetic.
 * Only target assembly and ordinary success comparison are implemented here.
 * Critical success/failure and automatic success rules remain excluded pending
 * verification against the campaign's exact Basic Set edition/page.
 */
function assertInteger(value, label) {
  if (!Number.isInteger(value)) throw new TypeError(`${label} должен быть целым числом.`);
}

export function calculateRollTarget({ baseTarget, publicModifier = 0, privateModifier = 0 } = {}) {
  for (const [value, label] of [[baseTarget, "Базовая цель"], [publicModifier, "Открытый модификатор"], [privateModifier, "Скрытый модификатор"]]) {
    assertInteger(value, label);
  }
  if (baseTarget < 1 || baseTarget > 30) throw new RangeError("Базовая цель должна быть от 1 до 30.");
  if (publicModifier < -30 || publicModifier > 30 || privateModifier < -30 || privateModifier > 30) {
    throw new RangeError("Модификатор должен быть от −30 до +30.");
  }
  return Object.freeze({
    publicTarget: baseTarget + publicModifier,
    effectiveTarget: baseTarget + publicModifier + privateModifier
  });
}

export function evaluateBasicSuccess(rolledTotal, target) {
  assertInteger(rolledTotal, "Результат 3d6");
  assertInteger(target, "Целевое число");
  if (rolledTotal < 3 || rolledTotal > 18) throw new RangeError("Результат 3d6 должен быть от 3 до 18.");
  return Object.freeze({ success: rolledTotal <= target, margin: target - rolledTotal });
}
