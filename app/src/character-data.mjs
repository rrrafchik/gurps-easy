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
