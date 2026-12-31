import test from "node:test";
import assert from "node:assert/strict";
import {
  emptyCharacterData, normalizeCharacterData, normalizeCharacterEntries, validateCharacterData
} from "../src/character-data.mjs";

test("new character data carries schema version 2 and GURPS attribute defaults", () => {
  const data = emptyCharacterData();
  assert.equal(data.schema_version, 2);
  assert.deepEqual(data.attributes, { st: 10, dx: 10, iq: 10, ht: 10 });
  assert.deepEqual(data.secondary_adjustments, { hp: 0, fp: 0, will: 0, per: 0, basicSpeed: 0, basicMove: 0 });
  assert.deepEqual(data.secondary_manual_adjustments, { hp: 0, fp: 0, will: 0, per: 0, basicSpeed: 0, basicMove: 0 });
  assert.deepEqual(data.skills, []);
  assert.deepEqual(data.combat.quick_access, { attributes: [], skills: [], weapons: [] });
});

test("normalizes missing and malformed sections without discarding valid sections", () => {
  const data = normalizeCharacterData({ background: "bad", attributes: null, skills: "bad", notes: 12, custom: true });
  assert.deepEqual(data.background, { concept: "", age: "", appearance: "", languages: "" });
  assert.deepEqual(data.attributes, { st: 10, dx: 10, iq: 10, ht: 10 });
  assert.deepEqual(data.skills, []);
  assert.equal(data.notes, "");
  assert.equal(data.custom, true);
  assert.equal(data.schema_version, 2);
});

test("preserves a newer integer schema version for forward compatibility", () => {
  assert.equal(normalizeCharacterData({ schema_version: 3 }).schema_version, 3);
});

test("converts legacy strings into stable structured records without losing text", () => {
  const normalized = normalizeCharacterEntries("skills", [" Фехтование ", "Выживание"]);
  assert.deepEqual(normalized, [
    { id: "legacy-skills-1", name: "Фехтование", notes: "" },
    { id: "legacy-skills-2", name: "Выживание", notes: "" }
  ]);
});

test("normalizes older object entries while preserving unknown properties", () => {
  const [entry] = normalizeCharacterEntries("equipment", [{ title: "Меч", weight: 2 }]);
  assert.equal(entry.id, "legacy-equipment-1");
  assert.equal(entry.name, "Меч");
  assert.equal(entry.notes, "");
  assert.equal(entry.weight, 2);
});

test("validates structured entries in all four sections", () => {
  const data = emptyCharacterData();
  data.skills.push({ id: "s1", name: "Фехтование", notes: "Учился у мастера" });
  data.advantages.push({ id: "a1", name: "Обострённый слух", notes: "" });
  data.disadvantages.push({ id: "d1", name: "Честность", notes: "Всегда держит слово" });
  data.equipment.push({ id: "e1", name: "Меч", notes: "Потёртые ножны", kind: "item" });
  assert.equal(validateCharacterData(data), data);
});

test("rejects strings, blank names, duplicate ids and invalid notes in structured sections", () => {
  const legacy = emptyCharacterData();
  legacy.skills.push("Фехтование");
  assert.throws(() => validateCharacterData(legacy), /должен быть объектом/);

  const blank = emptyCharacterData();
  blank.skills.push({ id: "s1", name: "  ", notes: "" });
  assert.throws(() => validateCharacterData(blank), /название должно содержать/);

  const duplicate = emptyCharacterData();
  duplicate.equipment.push({ id: "same", name: "Меч", notes: "", kind: "item" }, { id: "same", name: "Щит", notes: "", kind: "item" });
  assert.throws(() => validateCharacterData(duplicate), /повторяется id/);

  const badNotes = emptyCharacterData();
  badNotes.skills.push({ id: "s1", name: "Фехтование", notes: 42 });
  assert.throws(() => validateCharacterData(badNotes), /заметки должны быть текстом/);
});

test("rejects malformed envelope, non-finite attributes and unsupported schema versions", () => {
  const malformed = emptyCharacterData();
  malformed.attributes.st = Number.NaN;
  assert.throws(() => validateCharacterData(malformed), /должна быть числом/);
  const wrongList = emptyCharacterData();
  wrongList.skills = {};
  assert.throws(() => validateCharacterData(wrongList), /должен быть списком/);
  assert.throws(() => validateCharacterData({ ...emptyCharacterData(), schema_version: 1 }), /версия структуры/);
});


test("validates optional equipment mass and preserves legacy entries without mass", () => {
  const legacy = emptyCharacterData();
  legacy.equipment.push({ id: "old-1", name: "Старый меч", notes: "", kind: "item" });
  assert.equal(validateCharacterData(legacy), legacy);
  const valid = emptyCharacterData();
  valid.equipment.push({ id: "new-1", name: "Щит", notes: "", kind: "armor", weight: 4.25 });
  assert.equal(validateCharacterData(valid), valid);
  const negative = emptyCharacterData();
  negative.equipment.push({ id: "bad-1", name: "Груз", notes: "", kind: "item", weight: -0.1 });
  assert.throws(() => validateCharacterData(negative), /неотрицательным числом/);
  const text = emptyCharacterData();
  text.equipment.push({ id: "bad-2", name: "Груз", notes: "", kind: "item", weight: "2" });
  assert.throws(() => validateCharacterData(text), /неотрицательным числом/);
});


test("validates optional carried flag on equipment entries", () => {
  const valid = emptyCharacterData();
  valid.equipment.push({ id: "carried-1", name: "Меч", notes: "", kind: "weapon", weight: 3, carried: true });
  valid.equipment.push({ id: "stowed-1", name: "Запасной щит", notes: "", kind: "armor", weight: 5, carried: false });
  assert.equal(validateCharacterData(valid), valid);

  const invalid = emptyCharacterData();
  invalid.equipment.push({ id: "bad-flag", name: "Сундук", notes: "", kind: "item", carried: "no" });
  assert.throws(() => validateCharacterData(invalid), /признак переносимого предмета/);
});

test("validates equipment kinds and quick access references", () => {
  const data = emptyCharacterData();
  data.skills.push({ id: "skill-1", name: "Фехтование", notes: "" });
  data.equipment.push({ id: "weapon-1", name: "Рапира", notes: "", kind: "weapon" });
  data.combat.quick_access.attributes.push("dx");
  data.combat.quick_access.skills.push("skill-1");
  data.combat.quick_access.weapons.push("weapon-1");
  assert.equal(validateCharacterData(data), data);

  const dangling = structuredClone(data);
  dangling.combat.quick_access.skills.push("missing");
  assert.throws(() => validateCharacterData(dangling), /ссылка на отсутствующую запись/);

  const wrongKind = structuredClone(data);
  wrongKind.equipment[0].kind = "item";
  assert.throws(() => validateCharacterData(wrongKind), /ссылка на отсутствующую запись/);

  const duplicate = structuredClone(data);
  duplicate.combat.quick_access.weapons.push("weapon-1");
  assert.throws(() => validateCharacterData(duplicate), /повторяется ссылка/);
  const badAttribute = structuredClone(data);
  badAttribute.combat.quick_access.attributes.push("luck");
  assert.throws(() => validateCharacterData(badAttribute), /ссылка на отсутствующую запись/);

  const duplicateAttribute = structuredClone(data);
  duplicateAttribute.combat.quick_access.attributes.push("dx");
  assert.throws(() => validateCharacterData(duplicateAttribute), /повторяется ссылка/);

});


test("validates equipment quantity as a positive bounded integer", () => {
  const valid = emptyCharacterData();
  valid.equipment.push({ id: "stack-1", name: "Стрелы", notes: "", kind: "consumable", quantity: 24 });
  assert.equal(validateCharacterData(valid), valid);

  for (const quantity of [0, -1, 1.5, "3", 100001, Number.NaN]) {
    const invalid = emptyCharacterData();
    invalid.equipment.push({ id: "bad-stack", name: "Стрелы", notes: "", kind: "consumable", quantity });
    assert.throws(() => validateCharacterData(invalid), /количество должно быть целым числом/);
  }
});


test("validates structured weapon and armor details only on matching item kinds", () => {
  const weapon = emptyCharacterData();
  weapon.equipment.push({
    id: "weapon-1", name: "Меч", notes: "", kind: "weapon", equipped: true,
    weapon: { damage: "1d+2 cut", reach: "1", parry: "0", requiredST: "10" }
  });
  assert.equal(validateCharacterData(weapon), weapon);

  const armor = emptyCharacterData();
  armor.equipment.push({
    id: "armor-1", name: "Кожаная куртка", notes: "", kind: "armor",
    armor: { dr: "2", locations: "torso, arms" }
  });
  assert.equal(validateCharacterData(armor), armor);
});

test("rejects malformed or mismatched weapon and armor metadata", () => {
  const cases = [
    [{ id: "x", name: "Меч", notes: "", kind: "item", weapon: { damage: "1d" } }, /данные оружия допустимы только для оружия/],
    [{ id: "x", name: "Броня", notes: "", kind: "weapon", armor: { dr: "2" } }, /данные брони допустимы только для брони/],
    [{ id: "x", name: "Меч", notes: "", kind: "weapon", weapon: { damage: 2 } }, /поле damage должно быть текстом/],
    [{ id: "x", name: "Меч", notes: "", kind: "weapon", weapon: { customFormula: "1d" } }, /неизвестное поле customFormula/],
    [{ id: "x", name: "Броня", notes: "", kind: "armor", armor: { dr: "2", locations: "x".repeat(501) } }, /поле locations должно быть текстом/],
    [{ id: "x", name: "Меч", notes: "", kind: "weapon", equipped: "yes" }, /признак экипировки должен быть логическим/]
  ];
  for (const [entry, pattern] of cases) {
    const data = emptyCharacterData();
    data.equipment.push(entry);
    assert.throws(() => validateCharacterData(data), pattern);
  }
});


test("normalizes and validates purchased secondary characteristic adjustments", () => {
  const data = normalizeCharacterData({ secondary_adjustments: { hp: 2, fp: 1, basicSpeed: 0.5 } });
  assert.equal(data.secondary_adjustments.hp, 2);
  assert.equal(data.secondary_adjustments.fp, 1);
  assert.equal(data.secondary_adjustments.basicSpeed, 0.5);
  assert.equal(validateCharacterData(data), data);
  const invalid = structuredClone(data);
  invalid.secondary_adjustments.basicSpeed = 0.3;
  assert.throws(() => validateCharacterData(invalid), /шаг корректировки/);
  const unknown = structuredClone(data);
  unknown.secondary_adjustments.luck = 1;
  assert.throws(() => validateCharacterData(unknown), /Неизвестная корректировка/);
});


test("normalizes and validates GM manual secondary adjustments separately from purchases", () => {
  const data = normalizeCharacterData({
    secondary_adjustments: { hp: 2 },
    secondary_manual_adjustments: { hp: -1, basicSpeed: 0.25 }
  });
  assert.equal(data.secondary_adjustments.hp, 2);
  assert.equal(data.secondary_manual_adjustments.hp, -1);
  assert.equal(data.secondary_manual_adjustments.basicSpeed, 0.25);
  assert.equal(validateCharacterData(data), data);

  const invalid = structuredClone(data);
  invalid.secondary_manual_adjustments.basicSpeed = 0.3;
  assert.throws(() => validateCharacterData(invalid), /шаг корректировки/);
  const unknown = structuredClone(data);
  unknown.secondary_manual_adjustments.luck = 1;
  assert.throws(() => validateCharacterData(unknown), /Неизвестная корректировка/);
});


test("validates optional structured skill progression while preserving legacy skill entries", () => {
  const data = emptyCharacterData();
  data.skills.push(
    { id: "legacy", name: "Старый навык", notes: "" },
    { id: "skill-1", name: "Фехтование", notes: "", difficulty: "hard", attribute: "dx", points: 4, progression_locked: true }
  );
  assert.equal(validateCharacterData(data), data);
  const missingLockedMetadata = emptyCharacterData();
  missingLockedMetadata.skills.push({ id: "locked", name: "Некорректный навык", notes: "", progression_locked: true });
  assert.throws(() => validateCharacterData(missingLockedMetadata), /заблокированная прогрессия/);
  for (const patch of [
    { difficulty: "legendary", attribute: "dx", points: 1 },
    { difficulty: "easy", attribute: "foo", points: 1 },
    { difficulty: "easy", attribute: "dx", points: 3 },
    { difficulty: "easy", attribute: "dx", points: 1.5 },
    { difficulty: "easy", attribute: "dx", points: -1 }
  ]) {
    const invalid = emptyCharacterData();
    invalid.skills.push({ id: "bad", name: "Плохой навык", notes: "", ...patch });
    assert.throws(() => validateCharacterData(invalid), /Навык №1/);
  }
});

test("normalizes the perks section for new and legacy character documents", () => {
  const fresh = emptyCharacterData();
  assert.deepEqual(fresh.perks, []);
  const legacy = normalizeCharacterData({ advantages: [], quirks: [] });
  assert.deepEqual(legacy.perks, []);
  const normalized = normalizeCharacterData({
    perks: [{ name: "Alcohol Tolerance", library_entry_id: "perk-1", cost: 1 }]
  });
  assert.equal(normalized.perks[0].id, "legacy-perks-1");
  assert.equal(normalized.perks[0].name, "Alcohol Tolerance");
  assert.equal(normalized.perks[0].cost, 1);
  assert.equal(validateCharacterData(normalized), normalized);
});

test("validates optional perk library reference and CP cost", () => {
  const valid = emptyCharacterData();
  valid.perks.push({
    id: "perk-1", library_entry_id: "library-perk-1",
    name: "Shtick", cost: 2, notes: "Небольшая особенность"
  });
  assert.equal(validateCharacterData(valid), valid);

  for (const cost of [0, -1, 1.5, "2", 1001, Number.NaN]) {
    const invalid = emptyCharacterData();
    invalid.perks.push({ id: "perk-bad", name: "Перк", cost, notes: "" });
    assert.throws(() => validateCharacterData(invalid), /стоимость должна быть целым числом CP/);
  }

  const badReference = emptyCharacterData();
  badReference.perks.push({ id: "perk-bad", name: "Перк", library_entry_id: "", notes: "" });
  assert.throws(() => validateCharacterData(badReference), /некорректный идентификатор записи библиотеки/);
});

test("normalizes and validates purchased global perks with immutable CP cost", () => {
  const data = normalizeCharacterData({
    perks: [{
      id: "perk-1", library_entry_id: "library-1", name: "Shtick",
      notes: "Небольшая особенность", cost: 2, progression_locked: true
    }]
  });
  assert.equal(validateCharacterData(data), data);
  assert.equal(data.perks[0].library_entry_id, "library-1");
  assert.equal(data.perks[0].cost, 2);
  assert.equal(data.perks[0].progression_locked, true);
});

test("rejects invalid purchased perk costs and malformed library references", () => {
  for (const cost of [0, -1, 1.5, 1001, "2", Number.NaN]) {
    const data = emptyCharacterData();
    data.perks.push({ id: "perk-1", name: "Shtick", notes: "", cost });
    assert.throws(() => validateCharacterData(data), /стоимость должна быть целым числом CP/);
  }
  const badReference = emptyCharacterData();
  badReference.perks.push({ id: "perk-1", name: "Shtick", notes: "", library_entry_id: " " });
  assert.throws(() => validateCharacterData(badReference), /некорректный идентификатор записи библиотеки/);
});
