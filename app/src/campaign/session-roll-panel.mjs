import { button, el, errorText, field, notice, selectField } from "../core/dom.mjs";

export function createSessionRollPanel({ campaignId, sessionId, sessionApi, characterApi, canManage }) {
  const panel = el("section", "feature-card session-roll-panel");
  panel.append(el("h3", "", "Броски"));
  panel.append(el("p", "lead", "Физические и электронные 3d6. Игрок видит цель и результат; оценка остаётся у GM."));
  const list = el("div", "campaign-list");
  panel.append(list);

  const refresh = async () => {
    list.replaceChildren(el("p", "loading-state", "Загружаем броски…"));
    try {
      const rolls = await sessionApi.listSessionRolls(sessionId);
      list.replaceChildren();
      if (!rolls.length) list.append(el("p", "lead", "Бросков пока нет."));
      for (const roll of rolls) {
        const item = el("article", "campaign-card session-roll-item");
        item.append(el("strong", "", roll.source_label));
        item.append(el("span", "campaign-status", roll.status === "submitted" ? "Брошено" : "Ожидает броска"));
        if (roll.status === "pending") {
          const actions = el("div", "session-roll-actions");
          const physicalForm = el("form", "session-roll-physical");
          const total = field(physicalForm, "physical-total", "Сумма физических 3d6", { type: "number", required: true, value: "", maxLength: 2 });
          total.min = "3"; total.max = "18"; total.step = "1";
          const submitPhysical = button("Ввести результат");
          physicalForm.append(submitPhysical);
          physicalForm.addEventListener("submit", async event => {
            event.preventDefault();
            submitPhysical.disabled = true;
            try {
              await sessionApi.submitRollRequest(roll.id, roll.character_id, "physical", Number(total.value));
              await refresh();
            } catch (error) { notice(item, errorText(error), "error"); submitPhysical.disabled = false; }
          });
          const digital = el("button", "button button-secondary", "Бросить электронно");
          digital.type = "button";
          digital.addEventListener("click", async () => {
            digital.disabled = true;
            try { await sessionApi.submitRollRequest(roll.id, roll.character_id, "digital"); await refresh(); }
            catch (error) { notice(item, errorText(error), "error"); digital.disabled = false; }
          });
          actions.append(physicalForm, digital);
          item.append(actions);
        } else {
          item.append(el("p", "lead", `Результат: ${roll.rolled_total} · цель: ${roll.target}`));
          item.append(el("p", "caption", roll.roll_method === "digital" ? "Электронные 3d6" : "Физические 3d6"));
          if (canManage && roll.success !== null) {
            item.append(el("strong", "", roll.success ? `Успех · запас ${roll.margin}` : `Провал · недобор ${Math.abs(roll.margin)}`));
            if (roll.private_modifier !== null) item.append(el("p", "caption", `Скрытый модификатор GM: ${roll.private_modifier >= 0 ? "+" : ""}${roll.private_modifier}`));
          }
        }
        list.append(item);
      }
    } catch (error) {
      list.replaceChildren(el("p", "notice-error", errorText(error)));
    }
  };

  if (characterApi) {
    const selfForm = el("form", "auth-form");
    const selfCharacter = selectField(selfForm, "self-character", "Мой персонаж", []);
    const selfAttribute = selectField(selfForm, "self-attribute", "Проверка характеристики", [
      ["st", "Сила (ST)"], ["dx", "Ловкость (DX)"], ["iq", "Интеллект (IQ)"], ["ht", "Здоровье (HT)"]
    ]);
    const selfModifier = field(selfForm, "self-modifier", "Открытый модификатор", { type: "number", value: "0" });
    selfModifier.min = "-30"; selfModifier.max = "30"; selfModifier.step = "1";
    const selfSubmit = button("Бросить проверку");
    selfForm.append(selfSubmit);
    panel.append(selfForm);
    selfForm.addEventListener("submit", async event => {
      event.preventDefault();
      selfSubmit.disabled = true;
      try {
        await sessionApi.createSelfAttributeRoll(sessionId, selfCharacter.value, selfAttribute.value,
          Number(selfModifier.value), globalThis.crypto.randomUUID());
        notice(panel, "Проверка создана. Теперь выберите физические или электронные 3d6 ниже.", "success");
        await refresh();
      } catch (error) { notice(panel, errorText(error), "error"); }
      finally { selfSubmit.disabled = false; }
    });
    characterApi.list(campaignId).then(characters => {
      selfCharacter.replaceChildren();
      for (const character of characters) {
        const option = el("option", "", character.name);
        option.value = character.id;
        selfCharacter.append(option);
      }
      if (!characters.length) selfCharacter.append(el("option", "", "Нет персонажей"));
    }).catch(error => notice(panel, errorText(error), "error"));
  }

  if (canManage && characterApi) {
    const form = el("form", "auth-form");
    const characterSelect = selectField(form, "character", "Персонаж", []);
    const sourceType = selectField(form, "source-type", "Тип проверки", [
      ["attribute", "Характеристика"], ["skill", "Навык"], ["attack", "Атака"]
    ]);
    const sourceLabel = field(form, "source-label", "Проверка", { maxLength: 120 });
    const target = field(form, "base-target", "Базовая цель", { type: "number", value: "12" });
    target.min = "1"; target.max = "30"; target.step = "1";
    const publicModifier = field(form, "public-modifier", "Открытый модификатор", { type: "number", value: "0" });
    publicModifier.min = "-30"; publicModifier.max = "30"; publicModifier.step = "1";
    const privateModifier = field(form, "private-modifier", "Скрытый модификатор GM", { type: "number", value: "0" });
    privateModifier.min = "-30"; privateModifier.max = "30"; privateModifier.step = "1";
    const create = button("Запросить бросок");
    form.append(create);
    panel.append(form);
    form.addEventListener("submit", async event => {
      event.preventDefault();
      create.disabled = true;
      try {
        await sessionApi.createRollRequest(sessionId, characterSelect.value, {
          sourceType: sourceType.value, sourceLabel: sourceLabel.value,
          baseTarget: Number(target.value), publicModifier: Number(publicModifier.value),
          privateModifier: Number(privateModifier.value), idempotencyKey: globalThis.crypto.randomUUID()
        });
        sourceLabel.value = "";
        notice(panel, "Запрос броска создан.", "success");
        await refresh();
      } catch (error) { notice(panel, errorText(error), "error"); }
      finally { create.disabled = false; }
    });
    characterApi.list(campaignId).then(characters => {
      characterSelect.replaceChildren();
      for (const character of characters) {
        const option = el("option", "", character.name);
        option.value = character.id;
        characterSelect.append(option);
      }
      if (!characters.length) characterSelect.append(el("option", "", "Нет персонажей"));
    }).catch(error => notice(panel, errorText(error), "error"));
  }
  refresh();
  return panel;
}
