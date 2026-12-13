export function emptyCharacterData() {
  return {
    schema_version: 1,
    background: { concept: "", age: "", appearance: "", languages: "" },
    attributes: { st: 10, dx: 10, iq: 10, ht: 10 },
    skills: [],
    advantages: [],
    disadvantages: [],
    equipment: [],
    notes: ""
  };
}

function isPlainObject(value) {
  return value !== null && typeof value === "object"
    && !Array.isArray(value)
    && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}

export function normalizeCharacterData(data) {
  const base = emptyCharacterData();
  const source = isPlainObject(data) ? data : {};
  const background = isPlainObject(source.background) ? source.background : {};
  const attributes = isPlainObject(source.attributes) ? source.attributes : {};
  return {
    ...base,
    ...source,
    schema_version: Number.isInteger(source.schema_version) && source.schema_version >= 1 ? source.schema_version : 1,
    background: { ...base.background, ...background },
    attributes: { ...base.attributes, ...attributes },
    skills: Array.isArray(source.skills) ? source.skills : [],
    advantages: Array.isArray(source.advantages) ? source.advantages : [],
    disadvantages: Array.isArray(source.disadvantages) ? source.disadvantages : [],
    equipment: Array.isArray(source.equipment) ? source.equipment : [],
    notes: typeof source.notes === "string" ? source.notes : ""
  };
}

export function linesToList(value) {
  return String(value ?? "").split(/\r?\n/).map(item => item.trim()).filter(Boolean);
}

export function listToLines(value) {
  return Array.isArray(value) ? value.join("\n") : "";
}

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}

export function validateCharacterData(data) {
  if (!isPlainObject(data)) throw new TypeError("Данные персонажа должны быть объектом.");
  if (data.schema_version !== 1) throw new TypeError("Неподдерживаемая версия структуры листа персонажа.");
  if (!isPlainObject(data.background) || !isPlainObject(data.attributes)) {
    throw new TypeError("Разделы биографии и характеристик должны быть объектами.");
  }
  for (const key of ["concept", "age", "appearance", "languages"]) {
    if (typeof data.background[key] !== "string") throw new TypeError(`Поле background.${key} должно быть текстом.`);
  }
  for (const key of ["st", "dx", "iq", "ht"]) {
    if (typeof data.attributes[key] !== "number" || !Number.isFinite(data.attributes[key])) {
      throw new TypeError(`Характеристика ${key.toUpperCase()} должна быть числом.`);
    }
  }
  for (const key of ["skills", "advantages", "disadvantages", "equipment"]) {
    if (!Array.isArray(data[key])) throw new TypeError(`Раздел ${key} должен быть списком.`);
    if (data[key].some(item => typeof item !== "string" && !isPlainObject(item))) {
      throw new TypeError(`Элементы раздела ${key} должны быть текстом или объектами.`);
    }
  }
  if (typeof data.notes !== "string") throw new TypeError("Заметки должны быть текстом.");
  return data;
}
