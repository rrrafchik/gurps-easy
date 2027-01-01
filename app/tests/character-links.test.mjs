import test from "node:test";
import assert from "node:assert/strict";
import { emptyCharacterData } from "../src/character-data.mjs";
import { getCharacterReferenceLabels, removeCharacterEntryAndReferences } from "../src/character/character-links.mjs";

test("reports and clears quick access references when a linked skill or weapon is removed", () => {
  const data = emptyCharacterData();
  data.skills.push({ id: "skill-1", name: "Фехтование", notes: "" });
  data.equipment.push({ id: "weapon-1", name: "Рапира", kind: "weapon", notes: "" });
  data.combat.quick_access.skills.push("skill-1");
  data.combat.quick_access.weapons.push("weapon-1");

  assert.deepEqual(getCharacterReferenceLabels(data, "skills", "skill-1"), ["Быстрый доступ · навык «Фехтование»"]);
  assert.deepEqual(getCharacterReferenceLabels(data, "equipment", "weapon-1"), ["Быстрый доступ · оружие «Рапира»"]);
  const next = removeCharacterEntryAndReferences(data, "equipment", "weapon-1");
  assert.deepEqual(next.equipment, []);
  assert.deepEqual(next.combat.quick_access.weapons, []);
  assert.deepEqual(data.equipment, [{ id: "weapon-1", name: "Рапира", kind: "weapon", notes: "" }]);
  assert.deepEqual(data.combat.quick_access.weapons, ["weapon-1"]);
});

test("removing an unlinked item leaves quick access unchanged", () => {
  const data = emptyCharacterData();
  data.equipment.push({ id: "item-1", name: "Факел", kind: "item", notes: "" });
  const next = removeCharacterEntryAndReferences(data, "equipment", "item-1");
  assert.deepEqual(next.equipment, []);
  assert.deepEqual(next.combat.quick_access, { attributes: [], skills: [], weapons: [] });
});


test("removing a library-linked quirk removes only the character snapshot", () => {
  const data = emptyCharacterData();
  data.quirks.push({
    id: "quirk-1",
    library_entry_id: "library-quirk-1",
    name: "Не переносит запах дыма",
    notes: "Старается держаться подальше от костров.",
    source: "Общая библиотека"
  });

  const next = removeCharacterEntryAndReferences(data, "quirks", "quirk-1");

  assert.deepEqual(next.quirks, []);
  assert.equal(data.quirks.length, 1);
  assert.equal(data.quirks[0].library_entry_id, "library-quirk-1");
});
