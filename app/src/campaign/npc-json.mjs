const MAX_IMPORT_BYTES = 32768;
const LEGACY_KEYS = ["stats","skills","advantages","disadvantages","abilities","equipment","secrets"];

function plainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function pick(source, keys) {
  const result = {};
  for (const key of keys) if (source[key] !== undefined) result[key] = source[key];
  return result;
}
function unwrap(root) {
  for (const key of ["character","character_data","data","npc","sheet"]) {
    if (plainObject(root[key])) return root[key];
  }
  return root;
}

/** Accepts native GURPS Easy exports and common externally-authored character JSON.
 * Unknown keys are preserved inside stat_block; nothing is silently discarded.
 */
export function parseNpcJson(input) {
  const text = typeof input === "string" ? input : "";
  if (new TextEncoder().encode(text).length > MAX_IMPORT_BYTES) throw new TypeError("Файл NPC превышает 32 КБ.");
  if (!text.trim()) throw new TypeError("Вставьте JSON или выберите файл.");
  let parsed;
  try { parsed = JSON.parse(text); } catch { throw new TypeError("Файл не является корректным JSON."); }
  if (!plainObject(parsed)) throw new TypeError("Корень JSON должен быть объектом.");
  const source = unwrap(parsed);
  if (!plainObject(source)) throw new TypeError("Не найдена карточка персонажа внутри JSON.");
  const attributes = plainObject(source.attributes) ? source.attributes
    : plainObject(source.stats) && ["st","dx","iq","ht"].some(k => k in source.stats) ? source.stats : null;
  const statBlock = { ...source };
  if (attributes && source.stats === attributes) delete statBlock.stats;
  if (source.schema_version !== undefined && !Number.isInteger(source.schema_version)) {
    throw new TypeError("schema_version должен быть целым числом.");
  }
  const normalized = {
    format: "gurps-easy-npc-v1",
    source_format: source.schema_version ? "gurps-easy" : "external-json",
    imported_at: new Date().toISOString(),
    attributes: attributes ? pick(attributes, ["st","dx","iq","ht","hp","will","per","fp","basic_speed","basic_move"]) : {},
    stat_block: statBlock
  };
  if (!Object.keys(normalized.stat_block).length) throw new TypeError("В JSON нет данных персонажа.");
  return normalized;
}

export function migrateLegacyNpcPayload(payload = {}) {
  const source = plainObject(payload) ? payload : {};
  const oldBlock = {};
  for (const key of LEGACY_KEYS) if (source[key] !== undefined) oldBlock[key] = source[key];
  const statBlock = plainObject(source.stat_block) ? { ...source.stat_block, ...oldBlock } : oldBlock;
  const next = { ...source };
  for (const key of LEGACY_KEYS) delete next[key];
  if (Object.keys(statBlock).length) next.stat_block = statBlock;
  return next;
}

export function getNpcPublicFields(payload = {}) {
  return Object.fromEntries(["name","description","appearance","role","faction","location"]
    .filter(key => typeof payload[key] === "string" && payload[key].trim())
    .map(key => [key, payload[key]]));
}
