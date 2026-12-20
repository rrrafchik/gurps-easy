const CURRENT_CHARACTER_SCHEMA_VERSION = 2;

function isPlainObject(value) {
  return value !== null && typeof value === "object"
    && !Array.isArray(value)
    && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}

function isRecognizableLegacyV1(data) {
  if (!isPlainObject(data)) return false;
  if (!isPlainObject(data.background) || !isPlainObject(data.attributes)) return false;

  const backgroundKeys = ["concept", "age", "appearance", "languages"];
  const attributeKeys = ["st", "dx", "iq", "ht"];
  if (!backgroundKeys.every(key => typeof data.background[key] === "string")) return false;
  if (!attributeKeys.every(key => typeof data.attributes[key] === "number"
    && Number.isFinite(data.attributes[key]))) return false;

  return ["skills", "advantages", "disadvantages", "equipment"].every(key => Array.isArray(data[key]))
    && typeof data.notes === "string";
}

export class CharacterSchemaError extends TypeError {
  constructor(message, code) {
    super(message);
    this.name = "CharacterSchemaError";
    this.code = code;
  }
}

/**
 * Resolves the version of a character document.
 * A missing version is accepted only for the complete, recognizable legacy v1 envelope.
 */
export function resolveCharacterSchemaVersion(data) {
  if (!isPlainObject(data)) {
    throw new CharacterSchemaError(
      "Данные персонажа должны быть объектом.",
      "INVALID_CHARACTER_DATA"
    );
  }

  if (!Object.hasOwn(data, "schema_version")) {
    if (isRecognizableLegacyV1(data)) return 1;
    throw new CharacterSchemaError(
      "Не удалось определить версию старой карточки персонажа.",
      "INVALID_CHARACTER_DATA"
    );
  }

  if (!Number.isInteger(data.schema_version) || data.schema_version < 1) {
    throw new CharacterSchemaError(
      "Версия структуры карточки персонажа указана некорректно.",
      "INVALID_CHARACTER_DATA"
    );
  }

  if (data.schema_version > CURRENT_CHARACTER_SCHEMA_VERSION) {
    throw new CharacterSchemaError(
      `Версия структуры карточки ${data.schema_version} новее поддерживаемой. Обновите приложение.`,
      "UNSUPPORTED_CHARACTER_SCHEMA_VERSION"
    );
  }

  return data.schema_version;
}

/**
 * Prepares a character document in memory. It never writes to storage and never mutates input.
 * The callbacks keep schema normalization/validation owned by the character-data module.
 */
export function migrateCharacterData(data, { normalize, validate } = {}) {
  if (typeof normalize !== "function" || typeof validate !== "function") {
    throw new TypeError("Для подготовки карточки нужны функции нормализации и проверки.");
  }

  const version = resolveCharacterSchemaVersion(data);
  const input = JSON.parse(JSON.stringify(data));
  if (!Object.hasOwn(input, "schema_version")) input.schema_version = version;

  let migrated = input;
  let currentVersion = version;
  while (currentVersion < CURRENT_CHARACTER_SCHEMA_VERSION) {
    if (currentVersion === 1) migrated = migrateCharacterV1ToV2(migrated);
    else throw new CharacterSchemaError("Не найдена миграция версии карточки.", "MISSING_CHARACTER_MIGRATION");
    currentVersion++;
  }
  const normalized = normalize(migrated);
  validate(normalized);
  return normalized;
}

export function migrateCharacterV1ToV2(data) {
  if (!isPlainObject(data) || data.schema_version !== 1) {
    throw new CharacterSchemaError("Для перехода v1 → v2 нужна карточка версии 1.", "INVALID_CHARACTER_DATA");
  }
  if (!Array.isArray(data.equipment)) {
    throw new CharacterSchemaError("Список снаряжения карточки v1 повреждён.", "INVALID_CHARACTER_DATA");
  }
  return {
    ...data,
    schema_version: 2,
    equipment: data.equipment.map(item => isPlainObject(item) && item.kind === undefined ? { ...item, kind: "item" } : item),
    combat: {
      ...(isPlainObject(data.combat) ? data.combat : {}),
      quick_access: {
        skills: Array.isArray(data.combat?.quick_access?.skills) ? data.combat.quick_access.skills : [],
        weapons: Array.isArray(data.combat?.quick_access?.weapons) ? data.combat.quick_access.weapons : []
      }
    }
  };
}

/**
 * Compares JSON character documents without treating object key order as meaningful.
 * Array order remains meaningful because character entries are ordered lists.
 */
function stableJsonStringify(value) {
  if (Array.isArray(value)) {
    return `[${value.map(stableJsonStringify).join(",")}]`;
  }
  if (isPlainObject(value)) {
    return `{${Object.keys(value).sort().map(key =>
      `${JSON.stringify(key)}:${stableJsonStringify(value[key])}`
    ).join(",")}}`;
  }
  return JSON.stringify(value);
}

export function areCharacterDataEqual(left, right) {
  return stableJsonStringify(left) === stableJsonStringify(right);
}
