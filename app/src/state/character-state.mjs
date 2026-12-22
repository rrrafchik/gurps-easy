function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}

export function createInitialCharacterState(characterData) {
  const attributes = characterData?.attributes;
  if (!isRecord(attributes) || !Number.isInteger(attributes.st) || !Number.isInteger(attributes.ht)) {
    throw new TypeError("Для начального состояния нужны целые ST и HT.");
  }
  return Object.freeze({ currentHp: attributes.st, currentFp: attributes.ht, bodyState: {}, conditions: [] });
}

export function validateCharacterState(state) {
  if (!isRecord(state)) throw new TypeError("Состояние персонажа должно быть объектом.");
  if (!Number.isInteger(state.currentHp) || !Number.isInteger(state.currentFp)) {
    throw new TypeError("Текущие HP и FP должны быть целыми числами.");
  }
  if (!isRecord(state.bodyState)) throw new TypeError("Состояния частей тела должны быть объектом.");
  if (!Array.isArray(state.conditions)) throw new TypeError("Временные состояния должны быть списком.");
  return Object.freeze({
    currentHp: state.currentHp,
    currentFp: state.currentFp,
    bodyState: structuredClone(state.bodyState),
    conditions: structuredClone(state.conditions)
  });
}

export function canEditCharacterState(character, user) {
  return Boolean(character?.owner_id && user?.id && character.owner_id === user.id);
}

export function parseCurrentStateValues(hpValue, fpValue) {
  if (String(hpValue).trim() === "" || String(fpValue).trim() === "") {
    throw new TypeError("Укажите текущие значения HP и FP.");
  }
  const currentHp = Number(hpValue);
  const currentFp = Number(fpValue);
  if (!Number.isInteger(currentHp) || !Number.isInteger(currentFp)) {
    throw new TypeError("HP и FP должны быть целыми числами.");
  }
  return Object.freeze({ currentHp, currentFp });
}
