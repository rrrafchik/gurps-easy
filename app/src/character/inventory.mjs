const EQUIPMENT_KINDS = new Set(["item", "weapon", "armor", "tool", "consumable"]);

export function filterInventoryEntries(entries, { query = "", kind = "all", carried = "all" } = {}) {
  if (!Array.isArray(entries)) return [];
  const normalizedQuery = String(query).trim().toLocaleLowerCase("ru");
  return entries.filter(entry => {
    if (!entry || typeof entry !== "object") return false;
    if (normalizedQuery && !`${entry.name || ""} ${entry.notes || ""}`.toLocaleLowerCase("ru").includes(normalizedQuery)) return false;
    if (kind !== "all" && entry.kind !== kind) return false;
    if (carried === "carried" && entry.carried === false) return false;
    if (carried === "stowed" && entry.carried !== false) return false;
    return true;
  });
}

export function summarizeInventory(entries) {
  if (!Array.isArray(entries)) throw new TypeError("Инвентарь должен быть списком.");
  return entries.reduce((summary, entry) => {
    if (!entry || typeof entry !== "object") throw new TypeError("Запись инвентаря должна быть объектом.");
    const quantity = entry.quantity === undefined ? 1 : entry.quantity;
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100000) {
      throw new TypeError("Количество предмета должно быть целым числом от 1 до 100000.");
    }
    const kind = EQUIPMENT_KINDS.has(entry.kind) ? entry.kind : "item";
    summary.entries += 1;
    summary.units += quantity;
    summary.byKind[kind] += quantity;
    if (entry.carried === false) summary.stowedUnits += quantity;
    else summary.carriedUnits += quantity;
    return summary;
  }, {
    entries: 0,
    units: 0,
    carriedUnits: 0,
    stowedUnits: 0,
    byKind: { item: 0, weapon: 0, armor: 0, tool: 0, consumable: 0 }
  });
}

export function sortInventoryEntries(entries, sortBy = "name") {
  if (!Array.isArray(entries)) return [];
  const indexed = entries.map((entry, index) => ({ entry, index }));
  const compareText = (a, b) => String(a ?? "").localeCompare(String(b ?? ""), "ru", { sensitivity: "base" });
  indexed.sort((left, right) => {
    const a = left.entry || {};
    const b = right.entry || {};
    let result = 0;
    if (sortBy === "quantity-desc") {
      result = (Number(b.quantity ?? 1) || 0) - (Number(a.quantity ?? 1) || 0);
    } else if (sortBy === "weight-asc") {
      const aw = typeof a.weight === "number" ? a.weight : Number.POSITIVE_INFINITY;
      const bw = typeof b.weight === "number" ? b.weight : Number.POSITIVE_INFINITY;
      result = aw - bw;
    } else if (sortBy === "kind") {
      result = compareText(a.kind || "item", b.kind || "item");
    } else {
      result = compareText(a.name, b.name);
    }
    return result || left.index - right.index;
  });
  return indexed.map(item => item.entry);
}
