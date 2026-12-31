export function emptyCharacterData() {
  return {
    schema_version: 2,
    background: { concept: "", age: "", appearance: "", languages: "" },
    attributes: { st: 10, dx: 10, iq: 10, ht: 10 },
    secondary_adjustments: { hp: 0, fp: 0, will: 0, per: 0, basicSpeed: 0, basicMove: 0 },
    secondary_manual_adjustments: { hp: 0, fp: 0, will: 0, per: 0, basicSpeed: 0, basicMove: 0 },
    skills: [],
    advantages: [],
    disadvantages: [],
    quirks: [],
    perks: [],
    equipment: [],
    combat: { quick_access: { attributes: [], skills: [], weapons: [] } },
    notes: ""
  };
}

function isPlainObject(value) {
  return value !== null && typeof value === "object"
    && !Array.isArray(value)
    && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}

function legacyEntry(section, item, index) {
  if (typeof item === "string") {
    return { id: `legacy-${section}-${index + 1}`, name: item.trim(), notes: "" };
  }
  if (!isPlainObject(item)) return item;
  const name = typeof item.name === "string" ? item.name
    : typeof item.title === "string" ? item.title
      : typeof item.label === "string" ? item.label : "";
  return {
    ...item,
    id: typeof item.id === "string" && item.id.trim() ? item.id : `legacy-${section}-${index + 1}`,
    name,
    notes: typeof item.notes === "string" ? item.notes : ""
  };
}

export function normalizeCharacterEntries(section, entries) {
  if (!Array.isArray(entries)) return [];
  return entries.map((item, index) => legacyEntry(section, item, index));
}

export function normalizeCharacterData(data) {
  const base = emptyCharacterData();
  const source = isPlainObject(data) ? data : {};
  const background = isPlainObject(source.background) ? source.background : {};
  const attributes = isPlainObject(source.attributes) ? source.attributes : {};
  const secondaryAdjustments = isPlainObject(source.secondary_adjustments) ? source.secondary_adjustments : {};
  const secondaryManualAdjustments = isPlainObject(source.secondary_manual_adjustments) ? source.secondary_manual_adjustments : {};
  return {
    ...base,
    ...source,
    schema_version: Number.isInteger(source.schema_version) && source.schema_version >= 1 ? source.schema_version : 2,
    background: { ...base.background, ...background },
    attributes: { ...base.attributes, ...attributes },
    secondary_adjustments: { ...base.secondary_adjustments, ...secondaryAdjustments },
    secondary_manual_adjustments: { ...base.secondary_manual_adjustments, ...secondaryManualAdjustments },
    skills: normalizeCharacterEntries("skills", source.skills),
    advantages: normalizeCharacterEntries("advantages", source.advantages),
    disadvantages: normalizeCharacterEntries("disadvantages", source.disadvantages),
    perks: normalizeCharacterEntries("perks", source.perks),
    equipment: normalizeCharacterEntries("equipment", source.equipment).map(item =>
      isPlainObject(item) && item.kind === undefined ? { ...item, kind: "item" } : item
    ),
    combat: {
      ...(isPlainObject(source.combat) ? source.combat : {}),
      quick_access: {
        attributes: Array.isArray(source.combat?.quick_access?.attributes) ? source.combat.quick_access.attributes : [],
        skills: Array.isArray(source.combat?.quick_access?.skills) ? source.combat.quick_access.skills : [],
        weapons: Array.isArray(source.combat?.quick_access?.weapons) ? source.combat.quick_access.weapons : []
      }
    },
    notes: typeof source.notes === "string" ? source.notes : ""
  };
}

export function validateCharacterData(data) {
  if (!isPlainObject(data)) throw new TypeError("Данные персонажа должны быть объектом.");
  if (data.schema_version !== 2) throw new TypeError("Неподдерживаемая версия структуры листа персонажа.");
  if (!isPlainObject(data.background) || !isPlainObject(data.attributes)) {
    throw new TypeError("Разделы биографии и характеристик должны быть объектами.");
  }
  for (const key of ["concept", "age", "appearance", "languages"]) {
    if (typeof data.background[key] !== "string") throw new TypeError(`Поле background.${key} должно быть текстом.`);
  }
  for (const [field, label] of [
    ["secondary_adjustments", "Покупные корректировки вторичных характеристик"],
    ["secondary_manual_adjustments", "Ручные корректировки мастера"]
  ]) {
    if (data[field] !== undefined) {
      if (!isPlainObject(data[field])) throw new TypeError(`${label} должны быть объектом.`);
      for (const [key, value] of Object.entries(data[field])) {
        if (!["hp", "fp", "will", "per", "basicSpeed", "basicMove"].includes(key)) throw new TypeError(`Неизвестная корректировка: ${key}.`);
        if (typeof value !== "number" || !Number.isFinite(value)) throw new TypeError(`Корректировка ${key} должна быть числом.`);
        if (key === "basicSpeed" ? !Number.isInteger(value / 0.25) : !Number.isInteger(value)) throw new TypeError(`Некорректный шаг корректировки ${key}.`);
      }
    }
  }
  for (const key of ["st", "dx", "iq", "ht"]) {
    if (typeof data.attributes[key] !== "number" || !Number.isFinite(data.attributes[key])) {
      throw new TypeError(`Характеристика ${key.toUpperCase()} должна быть числом.`);
    }
  }
  for (const section of ["skills", "advantages", "disadvantages", "quirks", "perks", "equipment"]) {
    if (!Array.isArray(data[section])) throw new TypeError(`Раздел ${section} должен быть списком.`);
    const ids = new Set();
    data[section].forEach((item, index) => {
      if (!isPlainObject(item)) throw new TypeError(`Элемент ${section} должен быть объектом.`);
      if (typeof item.id !== "string" || !item.id.trim() || item.id.length > 100) {
        throw new TypeError(`Элемент ${section} №${index + 1}: некорректный id.`);
      }
      if (ids.has(item.id)) throw new TypeError(`Раздел ${section}: повторяется id записи.`);
      ids.add(item.id);
      if (typeof item.name !== "string" || !item.name.trim() || item.name.length > 200) {
        throw new TypeError(`Элемент ${section} №${index + 1}: название должно содержать от 1 до 200 символов.`);
      }
      if (typeof item.notes !== "string" || item.notes.length > 2000) {
        throw new TypeError(`Элемент ${section} №${index + 1}: заметки должны быть текстом до 2000 символов.`);
      }
      if (section === "skills") {
        if (item.progression_locked !== undefined && typeof item.progression_locked !== "boolean") {
          throw new TypeError(`Навык №${index + 1}: признак блокировки параметров должен быть логическим.`);
        }
        const hasSkillMetadata = ["difficulty", "attribute", "points"].some(key => item[key] !== undefined);
        if (item.progression_locked === true && !hasSkillMetadata) {
          throw new TypeError(`Навык №${index + 1}: заблокированная прогрессия требует структурированных параметров.`);
        }
        if (hasSkillMetadata) {
          if (!["easy", "average", "hard", "very_hard"].includes(item.difficulty)) {
            throw new TypeError(`Навык №${index + 1}: укажите корректную сложность GURPS.`);
          }
          if (!["st", "dx", "iq", "ht", "will", "per"].includes(item.attribute)) {
            throw new TypeError(`Навык №${index + 1}: укажите базовую характеристику ST/DX/IQ/HT.`);
          }
          if (!Number.isInteger(item.points) || item.points < 0 || item.points > 10000
            || (item.points !== 0 && item.points !== 1 && item.points !== 2 && item.points !== 4
              && item.points < 8 || item.points >= 8 && (item.points - 8) % 4 !== 0)) {
            throw new TypeError(`Навык №${index + 1}: очки должны соответствовать таблице стоимости GURPS.`);
          }
          if (item.points > 0 && item.progression_locked !== true) {
            throw new TypeError(`Навык №${index + 1}: оплаченный уровень должен быть защищён от прямого изменения.`);
          }
        }
      }
      if (section === "perks") {
        if (item.library_entry_id !== undefined
          && (typeof item.library_entry_id !== "string" || !item.library_entry_id.trim() || item.library_entry_id.length > 100)) {
          throw new TypeError(`Перк №${index + 1}: некорректный идентификатор записи библиотеки.`);
        }
        if (item.cost !== undefined
          && (!Number.isInteger(item.cost) || item.cost < 1 || item.cost > 1000)) {
          throw new TypeError(`Перк №${index + 1}: стоимость должна быть целым числом CP от 1 до 1000.`);
        }
      }
      if (section === "equipment" && item.equipped !== undefined && typeof item.equipped !== "boolean") {
        throw new TypeError(`Предмет снаряжения №${index + 1}: признак экипировки должен быть логическим.`);
      }
      if (section === "equipment" && item.weapon !== undefined) {
        if (item.kind !== "weapon" || !isPlainObject(item.weapon)) {
          throw new TypeError(`Предмет снаряжения №${index + 1}: данные оружия допустимы только для оружия.`);
        }
        for (const key of Object.keys(item.weapon)) {
          if (!["damage", "reach", "parry", "accuracy", "range", "rateOfFire", "shots", "bulk", "requiredST"].includes(key)) {
            throw new TypeError(`Оружие №${index + 1}: неизвестное поле ${key}.`);
          }
          if (item.weapon[key] !== undefined && (typeof item.weapon[key] !== "string" || item.weapon[key].length > 100)) {
            throw new TypeError(`Оружие №${index + 1}: поле ${key} должно быть текстом до 100 символов.`);
          }
        }
      }
      if (section === "equipment" && item.armor !== undefined) {
        if (item.kind !== "armor" || !isPlainObject(item.armor)) {
          throw new TypeError(`Предмет снаряжения №${index + 1}: данные брони допустимы только для брони.`);
        }
        for (const key of Object.keys(item.armor)) {
          if (!["dr", "locations", "notes"].includes(key)) {
            throw new TypeError(`Броня №${index + 1}: неизвестное поле ${key}.`);
          }
          if (item.armor[key] !== undefined && (typeof item.armor[key] !== "string" || item.armor[key].length > 500)) {
            throw new TypeError(`Броня №${index + 1}: поле ${key} должно быть текстом до 500 символов.`);
          }
        }
      }
      if (section === "equipment" && item.quantity !== undefined) {
        if (!Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 100000) {
          throw new TypeError(`Предмет снаряжения №${index + 1}: количество должно быть целым числом от 1 до 100000.`);
        }
      }
      if (section === "equipment" && item.weight !== undefined) {
        if (typeof item.weight !== "number" || !Number.isFinite(item.weight) || item.weight < 0) {
          throw new TypeError(`Предмет снаряжения №${index + 1}: масса должна быть неотрицательным числом в фунтах.`);
        }
      }
      if (section === "equipment" && item.carried !== undefined && typeof item.carried !== "boolean") {
        throw new TypeError(`Предмет снаряжения №${index + 1}: признак переносимого предмета должен быть логическим.`);
      }
      if (section === "equipment" && !["item", "weapon", "armor", "tool", "consumable"].includes(item.kind)) {
        throw new TypeError(`Предмет снаряжения №${index + 1}: неизвестный тип.`);
      }
    });
  }
  if (!isPlainObject(data.combat) || !isPlainObject(data.combat.quick_access)) {
    throw new TypeError("Боевой лист должен содержать быстрый доступ к записям.");
  }
  const attributes = new Set(["st", "dx", "iq", "ht"]);
  const skillIds = new Set(data.skills.map(item => item.id));
  const weapons = new Set(data.equipment.filter(item => item.kind === "weapon").map(item => item.id));
  for (const [section, available] of [["attributes", attributes], ["skills", skillIds], ["weapons", weapons]]) {
    const ids = data.combat.quick_access[section];
    if (!Array.isArray(ids)) throw new TypeError(`combat.quick_access.${section} должен быть списком.`);
    const seen = new Set();
    for (const id of ids) {
      if (typeof id !== "string" || !id.trim() || id.length > 100) {
        throw new TypeError(`combat.quick_access.${section}: некорректный id.`);
      }
      if (seen.has(id)) throw new TypeError(`combat.quick_access.${section}: повторяется ссылка.`);
      if (!available.has(id)) throw new TypeError(`combat.quick_access.${section}: ссылка на отсутствующую запись.`);
      seen.add(id);
    }
  }
  if (typeof data.notes !== "string") throw new TypeError("Заметки должны быть текстом.");
  return data;
}
