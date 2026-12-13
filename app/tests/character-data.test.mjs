import test from "node:test";
import assert from "node:assert/strict";
import { emptyCharacterData, normalizeCharacterData, linesToList, listToLines, validateCharacterData } from "../src/character-data.mjs";

test("new character data carries schema version 1 and GURPS attribute defaults", () => {
  const data = emptyCharacterData();
  assert.equal(data.schema_version, 1);
  assert.deepEqual(data.attributes, { st: 10, dx: 10, iq: 10, ht: 10 });
  assert.deepEqual(data.skills, []);
});

test("normalizes missing and malformed sections without discarding valid sections", () => {
  const data = normalizeCharacterData({ background: "bad", attributes: null, skills: "bad", notes: 12, custom: true });
  assert.deepEqual(data.background, { concept: "", age: "", appearance: "", languages: "" });
  assert.deepEqual(data.attributes, { st: 10, dx: 10, iq: 10, ht: 10 });
  assert.deepEqual(data.skills, []);
  assert.equal(data.notes, "");
  assert.equal(data.custom, true);
  assert.equal(data.schema_version, 1);
});

test("preserves a newer integer schema version for forward compatibility", () => {
  assert.equal(normalizeCharacterData({ schema_version: 3 }).schema_version, 3);
});

test("converts multiline editor values to and from arrays", () => {
  const lines = ["Фехтование", "Выживание", "Язык: русский"];
  assert.deepEqual(linesToList(listToLines(lines)), lines);
  assert.deepEqual(linesToList("  Фехтование  \r\n\n Выживание "), ["Фехтование", "Выживание"]);
  assert.equal(listToLines([]), "");
});

test("validates the complete version 1 payload while allowing structured future entries", () => {
  const data = emptyCharacterData();
  data.skills.push("Фехтование", { name: "Выживание", relativeLevel: 0 });
  assert.equal(validateCharacterData(data), data);
});

test("rejects malformed sections, non-finite attributes and unsupported schema versions", () => {
  const malformed = emptyCharacterData();
  malformed.attributes.st = Number.NaN;
  assert.throws(() => validateCharacterData(malformed), /должна быть числом/);
  const wrongList = emptyCharacterData();
  wrongList.skills = [42];
  assert.throws(() => validateCharacterData(wrongList), /текстом или объектами/);
  assert.throws(() => validateCharacterData({ ...emptyCharacterData(), schema_version: 2 }), /версия структуры/);
});
