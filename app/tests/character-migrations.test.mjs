import test from "node:test";
import assert from "node:assert/strict";
import {
  areCharacterDataEqual, CharacterSchemaError, migrateCharacterData, resolveCharacterSchemaVersion
} from "../src/character/character-migrations.mjs";
import {
  emptyCharacterData, normalizeCharacterData, validateCharacterData
} from "../src/character-data.mjs";

const prepare = data => migrateCharacterData(data, {
  normalize: normalizeCharacterData,
  validate: validateCharacterData
});

test("resolves the current schema version", () => {
  assert.equal(resolveCharacterSchemaVersion(emptyCharacterData()), 2);
});

test("accepts a recognizable legacy envelope without a version", () => {
  const legacy = emptyCharacterData();
  delete legacy.schema_version;
  assert.equal(resolveCharacterSchemaVersion(legacy), 1);
  assert.equal(prepare(legacy).schema_version, 2);
  assert.deepEqual(prepare(legacy).combat.quick_access, { attributes: [], skills: [], weapons: [] });
});

test("rejects a versionless object that does not match the known legacy envelope", () => {
  assert.throws(
    () => resolveCharacterSchemaVersion({ background: {}, skills: [] }),
    error => error instanceof CharacterSchemaError && error.code === "INVALID_CHARACTER_DATA"
  );
});

test("rejects malformed explicit versions instead of silently treating them as v1", () => {
  for (const schema_version of [0, -1, 1.5, "1", null, true]) {
    assert.throws(
      () => resolveCharacterSchemaVersion({ ...emptyCharacterData(), schema_version }),
      error => error instanceof CharacterSchemaError && error.code === "INVALID_CHARACTER_DATA"
    );
  }
});

test("rejects unsupported future versions without downgrading them", () => {
  for (const schema_version of [3, 4, 100]) {
    assert.throws(
      () => prepare({ ...emptyCharacterData(), schema_version }),
      error => error instanceof CharacterSchemaError
        && error.code === "UNSUPPORTED_CHARACTER_SCHEMA_VERSION"
    );
  }
});

test("preserves unknown fields and does not mutate the source document", () => {
  const source = emptyCharacterData();
  source.custom = { keep: true };
  source.background.customBackground = "keep";
  const before = JSON.stringify(source);

  const result = prepare(source);

  assert.equal(JSON.stringify(source), before);
  assert.deepEqual(result.custom, { keep: true });
  assert.equal(result.background.customBackground, "keep");
});

test("converts known legacy entry shapes in memory without changing the source", () => {
  const source = emptyCharacterData();
  delete source.schema_version;
  source.skills = [" Фехтование "];
  const result = prepare(source);

  assert.deepEqual(result.skills, [
    { id: "legacy-skills-1", name: "Фехтование", notes: "" }
  ]);
  assert.deepEqual(result.equipment, []);
  assert.equal(source.skills[0], " Фехтование ");
});

test("migrates schema v1 equipment to v2 without guessing item kinds", () => {
  const source = emptyCharacterData();
  source.schema_version = 1;
  delete source.combat;
  source.equipment = [
    { id: "old-item", name: "Старый предмет", notes: "", weight: 1, custom: "keep" },
    { id: "known-weapon", name: "Рапира", notes: "", kind: "weapon" }
  ];
  const before = structuredClone(source);
  const result = prepare(source);
  assert.equal(result.schema_version, 2);
  assert.equal(result.equipment[0].kind, "item");
  assert.equal(result.equipment[0].custom, "keep");
  assert.equal(result.equipment[1].kind, "weapon");
  assert.deepEqual(result.combat.quick_access, { attributes: [], skills: [], weapons: [] });
  assert.deepEqual(source, before);
});

test("rejects a failed validation without returning a partial document", () => {
  const source = emptyCharacterData();
  source.attributes.st = Number.NaN;
  assert.throws(() => prepare(source), /должна быть числом/);
  assert.equal(source.attributes.st !== source.attributes.st, true);
});

test("requires explicit normalization and validation callbacks", () => {
  assert.throws(() => migrateCharacterData(emptyCharacterData()), /функции нормализации и проверки/);
});

test("compares character JSON independently of object key order", () => {
  const stored = {
    schema_version: 1,
    background: { concept: "Герой", age: "30" },
    skills: [{ id: "s1", name: "Фехтование", notes: "" }]
  };
  const normalized = {
    skills: [{ notes: "", name: "Фехтование", id: "s1" }],
    background: { age: "30", concept: "Герой" },
    schema_version: 1
  };

  assert.equal(areCharacterDataEqual(stored, normalized), true);
});

test("keeps array order significant when comparing character JSON", () => {
  const first = { skills: [{ id: "s1" }, { id: "s2" }] };
  const reversed = { skills: [{ id: "s2" }, { id: "s1" }] };

  assert.equal(areCharacterDataEqual(first, reversed), false);
});

test("detects actual nested field changes while ignoring key order", () => {
  const first = { background: { age: "30", concept: "Герой" } };
  const changed = { background: { concept: "Другой герой", age: "30" } };

  assert.equal(areCharacterDataEqual(first, changed), false);
});
