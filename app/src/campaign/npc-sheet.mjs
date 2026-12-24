import { button, el, notice } from "../core/dom.mjs";
import { parseNpcJson } from "./npc-json.mjs";

const GROUPS = [
  ["overview", "Общее", []],
  ["attributes", "Характеристики", ["attributes", "stats", "характеристики", "статы"]],
  ["skills", "Навыки", ["skills", "навыки"]],
  ["advantages", "Преимущества", ["advantages", "преимущества"]],
  ["disadvantages", "Недостатки", ["disadvantages", "недостатки"]],
  ["abilities", "Способности", ["abilities", "способности", "powers"]],
  ["equipment", "Экипировка", ["equipment", "gear", "экипировка", "снаряжение"]],
  ["secrets", "Секреты", ["secrets", "секреты"]],
  ["other", "Прочие данные", []],
  ["source", "JSON", []]
];

const LABELS = {
  st: "СИЛ (ST)", dx: "ЛОВ (DX)", iq: "ИНТ (IQ)", ht: "ЗДР (HT)",
  hp: "HP", fp: "FP", will: "Воля", per: "Восприятие",
  basic_speed: "Базовая скорость", basic_move: "Базовое перемещение"
};

function valueNode(value) {
  if (value === null || value === undefined) return el("span", "npc-sheet-empty", "—");
  if (typeof value !== "object") return el("span", "", String(value));
  if (Array.isArray(value)) {
    const list = el("ul", "npc-sheet-list");
    for (const entry of value) {
      const item = el("li", "");
      item.append(valueNode(entry));
      list.append(item);
    }
    return list;
  }
  const table = el("dl", "npc-sheet-data");
  for (const [key, entry] of Object.entries(value)) {
    const term = el("dt", "", LABELS[key] || key);
    const detail = el("dd", "");
    detail.append(valueNode(entry));
    table.append(term, detail);
  }
  return table;
}

function categoryData(statBlock, category) {
  if (category === "overview") return {};
  const aliases = GROUPS.find(([key]) => key === category)?.[2] || [];
  if (category === "other" || category === "source") return {};
  const result = {};
  for (const alias of aliases) if (Object.hasOwn(statBlock, alias)) result[alias] = statBlock[alias];
  if (category === "attributes" && !Object.keys(result).length) {
    const attributes = Object.fromEntries(Object.entries(statBlock).filter(([key]) =>
      ["st", "dx", "iq", "ht", "hp", "fp", "will", "per", "basic_speed", "basic_move"].includes(key)));
    if (Object.keys(attributes).length) result.attributes = attributes;
  }
  return result;
}

export function createNpcSheet({ item, canManage, onClose, onSave }) {
  const sheet = el("section", "feature-card npc-sheet");
  const heading = el("div", "npc-sheet-heading");
  const title = el("h2", "", item.title || item.payload?.name || "NPC");
  const close = button("← К материалам", "button button-secondary");
  close.type = "button";
  close.addEventListener("click", onClose);
  heading.append(title, close);
  sheet.append(heading);
  const description = item.payload?.description;
  if (description) sheet.append(el("p", "lead", description));

  const statBlock = item.payload?.stat_block && typeof item.payload.stat_block === "object"
    ? structuredClone(item.payload.stat_block) : {};
  const usedKeys = new Set(GROUPS.flatMap(([, , aliases]) => aliases));
  const other = Object.fromEntries(Object.entries(statBlock).filter(([key]) =>
    !usedKeys.has(key) && !["st", "dx", "iq", "ht", "hp", "fp", "will", "per", "basic_speed", "basic_move"].includes(key)));

  const nav = el("div", "character-tabs npc-sheet-tabs");
  nav.setAttribute("role", "tablist");
  const content = el("section", "character-tab-panel npc-sheet-content");
  let active = "overview";
  const render = () => {
    nav.replaceChildren();
    for (const [key, label] of GROUPS) {
      if (key === "source" && !canManage) continue;
      if (key === "secrets" && !canManage && !item.payload?.secrets) continue;
      const tab = button(label, key === active ? "character-tab is-active" : "character-tab");
      tab.type = "button";
      tab.setAttribute("role", "tab");
      tab.setAttribute("aria-selected", String(key === active));
      tab.addEventListener("click", () => { active = key; render(); });
      nav.append(tab);
    }
    content.replaceChildren(el("h3", "character-section-title",
      GROUPS.find(([key]) => key === active)?.[1] || "NPC"));
    if (active === "overview") {
      for (const [key, label] of [["appearance", "Внешность"], ["role", "Роль"], ["faction", "Фракция"], ["location", "Местоположение"]]) {
        const value = item.payload?.[key];
        if (!value) continue;
        const row = el("div", "material-field");
        row.append(el("strong", "", label), el("p", "", String(value)));
        content.append(row);
      }
      if (!Object.keys(statBlock).length) content.append(el("p", "empty-state", "Лист статов пока не загружен."));
    } else if (active === "source") {
      const editor = el("textarea", "form-input npc-sheet-json-editor");
      editor.rows = 18;
      editor.maxLength = 32768;
      editor.value = JSON.stringify(statBlock, null, 2);
      const save = button("Сохранить лист NPC", "button button-primary");
      save.type = "button";
      save.addEventListener("click", async () => {
        save.disabled = true;
        try {
          const imported = parseNpcJson(editor.value);
          const nextPayload = { ...item.payload, stat_block: { ...imported.stat_block } };
          if (Object.hasOwn(nextPayload.stat_block, "secrets")) {
            if (!nextPayload.secrets) {
              const secrets = nextPayload.stat_block.secrets;
              nextPayload.secrets = typeof secrets === "string" ? secrets : JSON.stringify(secrets, null, 2);
            }
            delete nextPayload.stat_block.secrets;
          }
          await onSave(nextPayload);
          notice(sheet, "Лист NPC сохранён.", "success");
        } catch (error) {
          notice(sheet, error?.message || "Не удалось сохранить лист NPC.", "error");
          save.disabled = false;
        }
      });
      content.append(editor, save);
      content.append(el("p", "form-hint", "Редактируется исходная структура JSON. Неизвестные поля сохраняются без преобразования."));
    } else if (active === "secrets") {
      const secrets = item.payload?.secrets ?? statBlock.secrets;
      content.append(valueNode(secrets));
    } else if (active === "other") {
      content.append(valueNode(other));
    } else {
      const data = categoryData(statBlock, active);
      if (!Object.keys(data).length) content.append(el("p", "empty-state", "В импортированном JSON нет данных этого раздела."));
      else content.append(valueNode(data));
    }
  };
  sheet.append(nav, content);
  render();
  return sheet;
}
