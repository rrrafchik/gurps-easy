import test from "node:test";
import assert from "node:assert/strict";
import { filterInventoryEntries, summarizeInventory, sortInventoryEntries } from "../src/character/inventory.mjs";

const entries = [
  { id: "sword", name: "Меч", notes: "Стальной клинок", kind: "weapon", quantity: 1 },
  { id: "arrows", name: "Стрелы", notes: "Колчан", kind: "consumable", quantity: 20, carried: false },
  { id: "rope", name: "Верёвка", notes: "Пеньковая", kind: "tool", quantity: 2, carried: true },
  { id: "old", name: "Старый предмет", notes: "", kind: "item" }
];

test("inventory search is case-insensitive and checks notes", () => {
  assert.deepEqual(filterInventoryEntries(entries, { query: "СТАЛЬ" }).map(item => item.id), ["sword"]);
  assert.deepEqual(filterInventoryEntries(entries, { query: "верЁвка" }).map(item => item.id), ["rope"]);
});

test("inventory filters by type and carried state", () => {
  assert.deepEqual(filterInventoryEntries(entries, { kind: "weapon" }).map(item => item.id), ["sword"]);
  assert.deepEqual(filterInventoryEntries(entries, { carried: "carried" }).map(item => item.id), ["sword", "rope", "old"]);
  assert.deepEqual(filterInventoryEntries(entries, { carried: "stowed" }).map(item => item.id), ["arrows"]);
  assert.deepEqual(filterInventoryEntries(entries, { kind: "tool", carried: "stowed" }), []);
});

test("inventory summary counts records and units while preserving legacy quantity default", () => {
  assert.deepEqual(summarizeInventory(entries), {
    entries: 4,
    units: 24,
    carriedUnits: 4,
    stowedUnits: 20,
    byKind: { item: 1, weapon: 1, armor: 0, tool: 2, consumable: 20 }
  });
});

test("inventory summary rejects invalid quantities and malformed entries", () => {
  assert.throws(() => summarizeInventory([{ name: "bad", quantity: 0 }]), /Количество предмета/);
  assert.throws(() => summarizeInventory([{ name: "bad", quantity: 1.2 }]), /Количество предмета/);
  assert.throws(() => summarizeInventory([null]), /Запись инвентаря/);
  assert.throws(() => summarizeInventory({}), /должен быть списком/);
});

test("inventory sorting is stable, locale-aware, and does not mutate source", () => {
  const source = [
    { id: "z", name: "Яблоко", quantity: 2, weight: 3 },
    { id: "b", name: "Арбалет", quantity: 5, weight: 5 },
    { id: "a", name: "Арбалет", quantity: 5, weight: 1 },
    { id: "c", name: "Меч", quantity: 1 }
  ];
  const originalOrder = source.map(item => item.id);
  assert.deepEqual(sortInventoryEntries(source, "name").map(item => item.id), ["b", "a", "c", "z"]);
  assert.deepEqual(sortInventoryEntries(source, "quantity-desc").map(item => item.id), ["b", "a", "z", "c"]);
  assert.deepEqual(sortInventoryEntries(source, "weight-asc").map(item => item.id), ["a", "b", "z", "c"]);
  assert.deepEqual(source.map(item => item.id), originalOrder);
});
