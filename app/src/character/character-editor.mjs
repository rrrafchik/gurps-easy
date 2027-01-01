import { emptyCharacterData, normalizeCharacterData, validateCharacterData } from "../character-data.mjs";
import { areCharacterDataEqual, migrateCharacterData } from "../character/character-migrations.mjs";
import { calculateAttributePointCost, calculateAttributeIncreaseCost, calculateSecondaryCharacteristics, calculateBasicDamage, calculateEncumbrance, summarizeEquipmentWeight, calculateSkillLevel, calculateNextSkillPoints, calculateModifiedTraitLevelCost } from "../rules/gurps4e-character.mjs";
import { button, card, el, errorText, field, link, notice, selectField } from "../core/dom.mjs";
import { getCharacterReferenceLabels, removeCharacterEntryAndReferences } from "./character-links.mjs";
import { canEditCharacterState, parseCurrentStateValues } from "../state/character-state.mjs";
import { filterInventoryEntries, summarizeInventory, sortInventoryEntries } from "./inventory.mjs";

export function isGlobalTraitIncreaseDisabled(entry, catalogDefinition, level) {
  return !catalogDefinition || Boolean(catalogDefinition.archived_at)
    || (entry.cost_mode === "fixed" && level > 0)
    || (Number.isInteger(catalogDefinition.max_level) && level >= catalogDefinition.max_level);
}

export function getCharacterEditorReturnPath(campaignId) {
  return campaignId ? `/campaigns/${encodeURIComponent(campaignId)}/characters` : "/";
}

export function getOrCreatePersistentIdempotencyKey(storageKey, environment = globalThis) {
  if (typeof storageKey !== "string" || !storageKey) throw new Error("Не указан ключ операции.");
  let storage;
  let cryptoApi;
  try {
    storage = environment.localStorage;
    cryptoApi = environment.crypto;
  } catch {
    throw new Error("Безопасное начисление недоступно: браузер не разрешает сохранить ключ операции.");
  }
  if (!storage || typeof storage.getItem !== "function" || typeof storage.setItem !== "function") {
    throw new Error("Безопасное начисление недоступно: хранилище браузера отключено.");
  }
  let key;
  try { key = storage.getItem(storageKey); } catch {
    throw new Error("Не удалось прочитать ключ операции из хранилища браузера.");
  }
  if (key) return key;
  key = cryptoApi?.randomUUID?.();
  if (!key) throw new Error("Не удалось создать ключ безопасного начисления. Обновите страницу.");
  try {
    storage.setItem(storageKey, key);
    if (storage.getItem(storageKey) !== key) throw new Error("Ключ не сохранён.");
  } catch {
    throw new Error("Не удалось сохранить ключ операции. Начисление не отправлено.");
  }
  return key;
}

export function createCharacterEditorRenderer({ root, getRouter, session, campaignApi, characterApi, characterStateApi, sessionApi, libraryApi }) {
  const CHARACTER_TABS = [
    ["general", "Общее"], ["attributes", "Характеристики и статы"], ["skills", "Навыки"],
    ["advantages", "Преимущества"], ["disadvantages", "Недостатки"], ["quirks", "Причуды"], ["perks", "Перки"],
    ["combat", "Боевые параметры"], ["equipment", "Снаряжение"], ["notes", "Заметки"]
  ];
  return async function renderCharacterEditor({ campaignId = null, characterId = null } = {}) {
    const creating = !characterId;
    const panel = card(creating ? "Новый персонаж" : "Лист персонажа", "Вкладочный редактор персонажа GURPS 4e.");
    const backLink = link(getCharacterEditorReturnPath(campaignId), "← Назад к персонажам");
    panel.append(backLink);
    panel.append(el("p", "loading-state", "Подготавливаем лист…"));
    root.replaceChildren(panel);
    const user = session.getUser();
    let character = null;
    let campaign = null;
    let canEdit = creating;
    let canManage = false;
    try {
      if (creating) {
        campaign = await campaignApi.get(campaignId);
        if (!campaign) throw new Error("Кампания не найдена или недоступна.");
        const allowed = await campaignApi.hasPermission(campaignId, "character.create");
        if (!allowed) throw new Error("У вас нет права создавать персонажей в этой кампании.");
      } else {
        character = await characterApi.get(characterId);
        if (!character) throw new Error("Персонаж не найден или недоступен.");
        campaignId = character.campaign_id;
        campaign = await campaignApi.get(campaignId);
        canManage = await campaignApi.hasPermission(campaignId, "character.manage");
        canEdit = character.owner_id === user.id || canManage;
      }
      backLink.href = `#${getCharacterEditorReturnPath(campaignId)}`;
    } catch (error) {
      panel.querySelector(".loading-state").textContent = errorText(error);
      return;
    }
    let pendingCreation = null;
    let deletedCreationDraft = null;
    let recoveryNotice = "";
    if (creating) {
      const pendingKey = `gurps-easy:character-create:${user.id}:${campaignId}`;
      try {
        const rawPending = globalThis.localStorage?.getItem(pendingKey);
        if (rawPending) {
          pendingCreation = JSON.parse(rawPending);
          if (!pendingCreation?.idempotencyKey || !pendingCreation?.payload) {
            throw new Error("Повреждено сохранённое состояние создания персонажа. Оно не удалено; обратитесь к мастеру или поддержке.");
          }
          const savedPayload = pendingCreation.payload;
          if (savedPayload.campaignId !== campaignId || savedPayload.ownerId !== user.id
              || typeof savedPayload.name !== "string" || typeof savedPayload.concept !== "string"
              || !savedPayload.data || typeof savedPayload.data !== "object" || Array.isArray(savedPayload.data)
              || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(pendingCreation.idempotencyKey)) {
            throw new Error("Сохранённая операция создания не соответствует текущей кампании или пользователю либо повреждена. Данные не отправлены и не удалены.");
          }
          const creationStatus = await characterApi.getCreationResult(pendingCreation.idempotencyKey);
          if (creationStatus?.operation_found && creationStatus.character_id && creationStatus.character_exists) {
            const recovered = await characterApi.get(creationStatus.character_id);
            if (!recovered?.id) throw new Error("Персонаж создан, но карточку пока не удалось загрузить. Обновите страницу для повторного восстановления.");
            globalThis.localStorage.removeItem(pendingKey);
            getRouter().navigate(`/characters/${recovered.id}`);
            return;
          }
          if (creationStatus?.operation_found && creationStatus.character_id && !creationStatus.character_exists) {
            globalThis.localStorage.removeItem(pendingKey);
            deletedCreationDraft = pendingCreation.payload;
            pendingCreation = null;
            recoveryNotice = "Предыдущая операция создания завершилась успешно, но персонаж впоследствии был удалён. Черновик восстановлен; сохранение создаст нового персонажа с новым ключом.";
          }
          if (creationStatus?.operation_found && !creationStatus.character_id) {
            throw new Error("Сервер нашёл операцию создания без результата. Данные сохранены; повтор не выполняется автоматически.");
          }
        }
      } catch (error) {
        panel.querySelector(".loading-state").textContent = errorText(error);
        return;
      }
    }
    panel.querySelector(".loading-state")?.remove();
    if (recoveryNotice) notice(panel, recoveryNotice, "info");
    let traitCatalog = [];
    // Read-only compatibility catalog: existing character entries still reference campaign catalog IDs.
    try {
      traitCatalog = await campaignApi.listTraitCatalog(campaignId);
    } catch (error) {
      panel.append(el("p", "notice-error", `Не удалось загрузить совместимость старых черт: ${errorText(error)}`));
    }
    let migrationRequired = false;
    let initialData;
    try {
      initialData = creating ? emptyCharacterData() : migrateCharacterData(character.data, {
        normalize: normalizeCharacterData,
        validate: validateCharacterData
      });
      migrationRequired = !creating && !areCharacterDataEqual(initialData, character.data);
    } catch (error) {
      panel.append(el("p", "notice-error", errorText(error)));
      panel.append(el("p", "campaign-status", "Карточка не изменена. Обновите приложение или обратитесь к мастеру; исходные данные сохранены без изменений."));
      return;
    }
    const draft = structuredClone(pendingCreation?.payload?.data ?? deletedCreationDraft?.data ?? initialData);
    let nameValue = pendingCreation?.payload?.name ?? deletedCreationDraft?.name ?? character?.name ?? "";
    let conceptValue = pendingCreation?.payload?.concept ?? deletedCreationDraft?.concept ?? character?.concept ?? "";
    let activeTab = "general";
    const visibilityKeys = CHARACTER_TABS.filter(([key]) => key !== "advancement").map(([key]) => key);
    let visibleSections = Object.fromEntries(visibilityKeys.map(key => [key, character?.visible_sections?.[key] !== false]));
    const canManageVisibility = !creating && character.owner_id === user.id;
    let dirty = false;
    let saving = false;
    const tabNav = el("div", "character-tabs");
    tabNav.setAttribute("role", "tablist");
    tabNav.setAttribute("aria-label", "Разделы листа персонажа");
    const content = el("section", "character-tab-panel");
    content.setAttribute("aria-live", "polite");
    const status = el("p", "character-save-status", migrationRequired && canEdit
      ? "Формат карточки подготовлен к обновлению · требуется сохранение"
      : "Все изменения сохранены");
    const save = el("button", "button button-primary", creating && pendingCreation ? "Повторить создание" : "Сохранить персонажа");
    save.type = "button";
    const footer = el("div", "character-editor-footer");
    footer.append(status);
    if (canEdit) footer.append(save);
    panel.append(tabNav, content, footer);

    let compactCpValue = null;
    let accountDetails = null;
    let refreshAccount = async () => {};
    if (!creating) {
      const statePanel = el("section", "feature-card character-current-state character-vitals-strip");
      statePanel.setAttribute("data-testid", "character-current-state");
      const stateStatus = el("p", "campaign-status character-vitals-status", "Загружаем HP и FP…");
      const stateFields = el("div", "character-vitals-grid");
      compactCpValue = el("button", "character-vitals-cp", "CP · …");
      compactCpValue.type = "button";
      compactCpValue.setAttribute("aria-label", "Открыть характеристики и баланс очков персонажа");
      compactCpValue.addEventListener("click", () => {
        if (accountDetails) {
          accountDetails.open = true;
          accountDetails.scrollIntoView?.({ behavior: "smooth", block: "nearest" });
        } else {
          activeTab = "attributes";
          renderTab();
        }
      });
      compactCpValue.hidden = !(character.owner_id === user.id || canManage);
      const canEditState = canEditCharacterState(character, user);
      const controls = {};
      for (const [key, label] of [["hp", "HP"], ["fp", "FP"]]) {
        const wrap = el("div", "form-field character-current-stat");
        const baseMaximum = Number.isInteger(character.data?.attributes?.[key === "hp" ? "st" : "ht"])
          ? character.data.attributes[key === "hp" ? "st" : "ht"] : null;
        const paidAdjustment = Number.isFinite(character.data?.secondary_adjustments?.[key])
          ? character.data.secondary_adjustments[key] : 0;
        const manualAdjustment = Number.isFinite(character.data?.secondary_manual_adjustments?.[key])
          ? character.data.secondary_manual_adjustments[key] : 0;
        const maximum = baseMaximum === null ? null : baseMaximum + paidAdjustment + manualAdjustment;
        const maxLabel = el("span", "", maximum === null ? label : `${label} · максимум ${maximum}`);
        maxLabel.dataset.currentMaximum = key;
        wrap.append(maxLabel);
        const row = el("div", "character-current-stat-controls");
        const decrease = el("button", "button button-secondary character-stat-step", "−");
        decrease.type = "button";
        decrease.setAttribute("aria-label", `Уменьшить ${label}`);
        const input = el("input", "form-input character-current-stat-input");
        input.type = "number";
        input.step = "1";
        input.inputMode = "numeric";
        input.setAttribute("aria-label", `Текущие ${label}`);
        input.readOnly = !canEditState;
        const increase = el("button", "button button-secondary character-stat-step", "+");
        increase.type = "button";
        increase.setAttribute("aria-label", `Увеличить ${label}`);
        decrease.hidden = !canEditState;
        increase.hidden = !canEditState;
        row.append(decrease, input, increase);
        wrap.append(row);
        stateFields.append(wrap);
        controls[key] = { input, decrease, increase };
      }
      statePanel.append(stateFields, compactCpValue, stateStatus);
      panel.insertBefore(statePanel, tabNav);
      let currentState = null;
      let stateSaving = false;

      const setControlsDisabled = disabled => {
        for (const control of Object.values(controls)) {
          control.input.disabled = disabled;
          control.decrease.disabled = disabled;
          control.increase.disabled = disabled;
        }
      };
      const saveValues = async (nextHp, nextFp) => {
        if (!currentState || stateSaving || !characterStateApi || !canEditState) return;
        let values;
        try {
          values = parseCurrentStateValues(String(nextHp), String(nextFp));
        } catch (error) {
          stateStatus.textContent = error.message;
          return;
        }
        stateSaving = true;
        setControlsDisabled(true);
        stateStatus.textContent = "Сохраняем…";
        try {
          currentState = await characterStateApi.update(character.id, {
            currentHp: values.currentHp,
            currentFp: values.currentFp,
            bodyState: currentState.bodyState,
            conditions: currentState.conditions
          }, currentState.version);
          controls.hp.input.value = String(currentState.currentHp);
          controls.fp.input.value = String(currentState.currentFp);
          stateStatus.textContent = "Сохранено";
        } catch (error) {
          stateStatus.textContent = error.code === "CHARACTER_STATE_VERSION_CONFLICT"
            ? "Состояние изменилось в другом окне. Обновите лист, чтобы получить актуальные значения."
            : errorText(error);
        } finally {
          stateSaving = false;
          setControlsDisabled(!currentState);
        }
      };
      const commitInput = () => {
        if (!currentState || stateSaving) return;
        saveValues(controls.hp.input.value, controls.fp.input.value);
      };
      for (const key of ["hp", "fp"]) {
        const control = controls[key];
        control.input.addEventListener("change", commitInput);
        control.input.addEventListener("keydown", event => {
          if (event.key === "Enter") {
            event.preventDefault();
            control.input.blur();
          }
        });
        control.decrease.addEventListener("click", () => {
          const other = controls[key === "hp" ? "fp" : "hp"].input.value;
          const next = Number(control.input.value) - 1;
          saveValues(key === "hp" ? next : other, key === "fp" ? next : other);
        });
        control.increase.addEventListener("click", () => {
          const other = controls[key === "hp" ? "fp" : "hp"].input.value;
          const next = Number(control.input.value) + 1;
          saveValues(key === "hp" ? next : other, key === "fp" ? next : other);
        });
      }
      const loadState = async () => {
        if (!characterStateApi) {
          currentState = null;
          setControlsDisabled(true);
          stateStatus.textContent = "Не подключён API текущего состояния. Обновите приложение и сообщите об ошибке.";
          return;
        }
        setControlsDisabled(true);
        stateStatus.textContent = "Загружаем HP и FP…";
        try {
          const loaded = await characterStateApi.get(character.id);
          if (!loaded) throw new Error("Состояние персонажа недоступно.");
          currentState = loaded;
          controls.hp.input.value = String(loaded.currentHp);
          controls.fp.input.value = String(loaded.currentFp);
          setControlsDisabled(!canEditState);
          stateStatus.textContent = canEditState
            ? "Изменения сохраняются автоматически."
            : "Только просмотр. Текущие HP и FP изменяет владелец персонажа.";
        } catch (error) {
          currentState = null;
          controls.hp.input.value = "";
          controls.fp.input.value = "";
          setControlsDisabled(true);
          stateStatus.textContent = errorText(error);
        }
      };
      loadState();
    }

    if (!creating && characterApi.getPointAccount && (character.owner_id === user.id || canManage)) {
      const accountCard = el("section", "feature-card character-point-account");
      accountCard.setAttribute("data-testid", "character-point-account");
      accountCard.append(el("h2", "", "Очки развития персонажа"));
      const accountStatus = el("p", "campaign-status", "Загружаем баланс CP…");
      accountCard.append(accountStatus);
      const ledgerSection = el("section", "character-point-ledger");
      ledgerSection.append(el("h3", "", "История операций"));
      const ledgerStatus = el("p", "campaign-status", "Загружаем историю CP…");
      const ledgerList = el("div", "character-point-ledger-list");
      ledgerSection.append(ledgerStatus, ledgerList);
      const ledgerCategoryLabels = {
        session: "Награда за сессию",
        attributes: "Базовые характеристики",
        secondary: "Вторичные характеристики",
        skills: "Навыки",
        advantages: "Преимущества",
        disadvantages: "Недостатки",
        abilities: "Способности",
        correction: "Корректировка",
        perks: "Перки"
      };
      refreshAccount = async (message = "") => {
        const account = await characterApi.getPointAccount(character.id);
        accountStatus.textContent = `Получено: ${account.earned} CP · Потрачено: ${account.spent} CP · Доступно: ${account.available} CP${message ? " · " + message : ""}`;
        if (typeof compactCpValue !== "undefined" && compactCpValue) compactCpValue.textContent = `CP · ${account.available}`;
        try {
          const entries = await characterApi.listPointLedger(character.id, 50);
          ledgerList.replaceChildren();
          ledgerStatus.textContent = entries.length ? `Последние ${entries.length} операций` : "Операций пока нет.";
          for (const entry of entries) {
            const row = el("article", "character-point-ledger-row");
            const heading = el("div", "character-point-ledger-heading");
            heading.append(
              el("strong", "", ledgerCategoryLabels[entry.category] || "Операция с CP"),
              el("span", Number(entry.delta) > 0 ? "character-point-ledger-credit" : "character-point-ledger-debit",
                `${Number(entry.delta) > 0 ? "+" : "−"}${Math.abs(Number(entry.delta))} CP`)
            );
            row.append(heading);
            if (entry.description) row.append(el("p", "", entry.description));
            if (entry.created_at) {
              const createdAt = new Date(entry.created_at);
              row.append(el("time", "", Number.isNaN(createdAt.getTime()) ? "" : createdAt.toLocaleString("ru-RU")));
            }
            ledgerList.append(row);
          }
        } catch (error) {
          ledgerList.replaceChildren();
          ledgerStatus.textContent = `История CP временно недоступна: ${errorText(error)}`;
        }
        return account;
      };
      if (canManage) {
        const awardAmount = field(accountCard, "awardAmount", "Начислить очки персонажа (CP)", { type: "number", value: "1" });
        awardAmount.min = "1"; awardAmount.max = "1000"; awardAmount.step = "1";
        const awardReason = field(accountCard, "awardReason", "Причина начисления", { value: "Награда за сессию", maxLength: 500 });
        const awardButton = button("Начислить CP", "button button-secondary");
        awardButton.addEventListener("click", async () => {
          const amount = Number(awardAmount.value);
          if (!Number.isInteger(amount) || amount < 1 || amount > 1000 || !awardReason.value.trim()) {
            accountStatus.textContent = "Укажите целое количество CP от 1 до 1000 и причину.";
            return;
          }
          awardButton.disabled = true;
          try {
            const storageKey = `gurps-easy:cp-award:${character.id}:${amount}:${awardReason.value.trim()}`;
            const idempotencyKey = getOrCreatePersistentIdempotencyKey(storageKey);
            await characterApi.awardPoints(character.id, amount, awardReason.value, idempotencyKey);
            await refreshAccount("Очки начислены.");
            try { globalThis.localStorage?.removeItem(storageKey); } catch {}
          } catch (error) { accountStatus.textContent = errorText(error); }
          finally { awardButton.disabled = false; }
        });
        accountCard.append(awardButton);
      }
      accountCard.append(el("p", "lead", "Игрок самостоятельно меняет характеристики за доступные CP. Повышение списывает очки сразу; понижение не возвращает потраченные очки. Мастер может отдельно начислить CP, если считает это необходимым."));
      refreshAccount().catch(error => {
        accountStatus.textContent = errorText(error);
        if (compactCpValue) compactCpValue.textContent = "CP · ошибка";
      });
      accountCard.append(ledgerSection);
      accountDetails = el("details", "character-point-details");
      const summary = el("summary", "", "Баланс CP");
      accountDetails.append(summary, accountCard);
      panel.insertBefore(accountDetails, tabNav);

    }

    const syncFields = () => {
      const name = content.querySelector('[name="characterName"]');
      const concept = content.querySelector('[name="characterConcept"]');
      if (name) nameValue = name.value;
      if (concept) conceptValue = concept.value;
      for (const node of content.querySelectorAll("[data-draft-path]")) {
        const path = node.dataset.draftPath.split(".");
        let target = draft;
        for (let i = 0; i < path.length - 1; i++) target = target[path[i]];
        const key = path[path.length - 1];
        if (node.dataset.valueType === "number") target[key] = Number(node.value);
        else if (node.dataset.valueType === "list") target[key] = linesToList(node.value);
        else target[key] = node.value;
      }
    };
    const makeInput = (parent, label, name, value, options = {}) => {
      const wrap = el("label", "form-field");
      wrap.append(el("span", "", label));
      const input = options.rows ? el("textarea", "form-input") : el("input", "form-input");
      input.name = name;
      if (options.rows) input.rows = options.rows;
      else input.type = options.type || "text";
      input.value = value ?? "";
      if (options.min !== undefined) input.min = String(options.min);
      if (options.max !== undefined) input.max = String(options.max);
      if (options.maxLength) input.maxLength = options.maxLength;
      input.addEventListener("input", () => { dirty = true; status.textContent = "Есть несохранённые изменения"; });
      wrap.append(input); parent.append(wrap); return input;
    };
    const renderTab = () => {
      syncFields();
      tabNav.replaceChildren();
      for (const [key, label] of CHARACTER_TABS) {
        const tab = el("button", key === activeTab ? "character-tab is-active" : "character-tab", label);
        tab.type = "button"; tab.id = `character-tab-${key}`;
        tab.setAttribute("role", "tab");
        tab.setAttribute("aria-selected", String(key === activeTab));
        tab.setAttribute("aria-controls", "character-tab-content");
        tab.addEventListener("click", () => { activeTab = key; renderTab(); });
        tabNav.append(tab);
      }
      content.replaceChildren();
      content.id = "character-tab-content";
      content.setAttribute("role", "tabpanel");
      content.setAttribute("aria-labelledby", `character-tab-${activeTab}`);
      const heading = CHARACTER_TABS.find(([key]) => key === activeTab)?.[1];
      content.append(el("h2", "character-section-title", heading));
      if (canManageVisibility) {
        const visibilityToggle = el("button", "button button-secondary character-visibility-toggle",
          visibleSections[activeTab] ? "Скрыть раздел от игроков" : "Открыть раздел для игроков");
        visibilityToggle.type = "button";
        visibilityToggle.setAttribute("aria-pressed", String(!visibleSections[activeTab]));
        visibilityToggle.addEventListener("click", async () => {
          const next = { ...visibleSections, [activeTab]: !visibleSections[activeTab] };
          visibilityToggle.disabled = true;
          try {
            const updated = await characterApi.updateVisibility(character.id, next);
            visibleSections = { ...next };
            character.visible_sections = updated.visible_sections || next;
            status.textContent = visibleSections[activeTab]
              ? "Раздел открыт для игроков"
              : "Раздел скрыт от игроков";
            renderTab();
          } catch (error) {
            notice(panel, errorText(error), "error");
            visibilityToggle.disabled = false;
          }
        });
        content.append(visibilityToggle);
      }
      if (!canEdit && !visibleSections[activeTab]) {
        content.append(el("p", "empty-state", "Владелец персонажа скрыл этот раздел."));
        return;
      }
      if (activeTab === "general") {
        makeInput(content, "Имя персонажа", "characterName", nameValue, { maxLength: 120 });
        makeInput(content, "Краткая концепция", "characterConcept", conceptValue, { maxLength: 500, rows: 2 });
        makeInput(content, "Возраст", "age", draft.background.age, { maxLength: 40 }).dataset.draftPath = "background.age";
        makeInput(content, "Внешность", "appearance", draft.background.appearance, { maxLength: 1000, rows: 3 }).dataset.draftPath = "background.appearance";
        makeInput(content, "Языки", "languages", draft.background.languages, { maxLength: 500, rows: 2 }).dataset.draftPath = "background.languages";
      } else if (activeTab === "attributes") {
        content.append(el("p", "lead", "Базовые характеристики GURPS 4e. Начальные значения указаны как 10; стоимость характеристик и производные показатели пересчитываются автоматически."));
        const attributeInputs = {};
        for (const [key, label] of [["st","СИЛ (ST)"],["dx","ЛОВ (DX)"],["iq","ИНТ (IQ)"],["ht","ЗДР (HT)"]]) {
          makeInput(content, label, key, draft.attributes[key], { type: "number" });
          const input = content.lastChild.querySelector("input");
          input.readOnly = !creating;
          input.title = creating ? "Исходное значение характеристики при создании персонажа." : character?.owner_id === user.id ? "Игрок может повышать и понижать характеристику кнопками; повышение списывает CP, понижение не возвращает их." : "Мастер управляет CP-балансом; характеристики изменяет владелец персонажа за CP.";
          input.step = "1";
          input.dataset.draftPath = `attributes.${key}`;
          input.dataset.valueType = "number";
          attributeInputs[key] = input;
          if (!creating && character.owner_id === user.id && characterApi.adjustAttribute) {
            const pointCost = calculateAttributeIncreaseCost(key);
            const adjust = async (direction, control) => {
              const storageKey = `gurps-easy:attribute-adjustment:${character.id}:${key}:${direction}`;
              control.disabled = true;
              requestStatus.textContent = direction > 0 ? `Повышаем ${label}…` : `Понижаем ${label}…`;
              try {
                const operationKey = getOrCreatePersistentIdempotencyKey(storageKey);
                const result = await characterApi.adjustAttribute(character.id, key, direction, operationKey);
                const refreshed = await characterApi.get(character.id);
                try { globalThis.localStorage?.removeItem(storageKey); } catch {}
                character = refreshed;
                draft.attributes[key] = refreshed.data.attributes[key];
                input.value = String(refreshed.data.attributes[key]);
                requestStatus.textContent = `${label}: ${result.previous_value} → ${result.new_value}.${direction > 0 ? ` Списано ${result.cost} CP.` : " CP не возвращаются."}${result.notification_count ? " Мастер уведомлён." : ""}`;
                await refreshAccount();
                refreshDerived();
              } catch (error) {
                requestStatus.textContent = errorText(error);
              } finally {
                control.disabled = false;
              }
            };
            const increase = button(`+1 · ${pointCost} CP`, "button button-secondary character-attribute-purchase");
            const decrease = button("−1 · без возврата CP", "button button-secondary character-attribute-decrease");
            increase.type = "button";
            decrease.type = "button";
            increase.addEventListener("click", () => adjust(1, increase));
            decrease.addEventListener("click", () => adjust(-1, decrease));
            const controls = el("div", "character-advancement-controls");
            controls.append(increase, decrease);
            content.lastChild.append(controls);
          }
          if (canEdit) {
            const pin = el("button", "button button-secondary character-attribute-pin",
              draft.combat.quick_access.attributes.includes(key) ? "Убрать из боевого быстрого доступа" : "В боевой быстрый доступ");
            pin.type = "button";
            pin.addEventListener("click", () => {
              const ids = draft.combat.quick_access.attributes;
              draft.combat.quick_access.attributes = ids.includes(key) ? ids.filter(id => id !== key) : [...ids, key];
              markDirty();
              renderTab();
            });
            content.append(pin);
          }
        }
        const adjustmentInputs = {};
        for (const key of ["hp","fp","will","per","basicSpeed","basicMove"]) {
          adjustmentInputs[key] = { value: draft.secondary_manual_adjustments?.[key] ?? 0 };
        }
        const derivedCard = el("section", "feature-card");
        derivedCard.append(el("h3", "", "Вторичные характеристики"));
        const derivedGrid = el("div", "character-derived-grid");
        derivedCard.append(derivedGrid);
        const cost = el("p", "lead");
        derivedCard.append(cost);
        const requestStatus = el("p", "campaign-status");
        derivedCard.append(requestStatus);
        const refreshDerived = () => {
          const values = Object.fromEntries(Object.entries(attributeInputs).map(([key, input]) => [key, Number(input.value)]));
          if (Object.values(values).some(value => !Number.isFinite(value) || !Number.isInteger(value))) {
            derivedGrid.replaceChildren(el("p", "notice-error", "Введите целые числовые значения всех четырёх характеристик."));
            cost.textContent = "";
            return;
          }
          try {
            const adjustments = Object.fromEntries(Object.entries(adjustmentInputs).map(([key, input]) => [key, Number(draft.secondary_adjustments?.[key] ?? 0) + Number(input.value)]));
            const derived = calculateSecondaryCharacteristics(values, adjustments);
            derivedGrid.replaceChildren();
            const displayStats = [
              ["HP", derived.hp, "", "hp", 2, "+1"],
              ["FP", derived.fp, "", "fp", 3, "+1"],
              ["Воля", derived.will, "", "will", 5, "+1"],
              ["Восприятие", derived.per, "", "per", 5, "+1"],
              ["Базовая скорость", derived.basicSpeed, "", "basicSpeed", 5, "+0,25"],
              ["Перемещение", derived.basicMove, "", "basicMove", 5, "+1"],
              ["Уклонение", derived.dodge, "", null, null, null],
              ["Basic Lift", derived.basicLift, " фунт.", null, null, null]
            ];
            for (const [label, value, unit, statKey, pointCost, stepLabel] of displayStats) {
              const item = el("div", "derived-stat");
              item.append(el("span", "derived-stat-label", label), el("strong", "derived-stat-value", `${value}${unit}`));
              if (statKey && character?.owner_id === user.id && !creating && characterApi.adjustSecondaryCharacteristic) {
                const adjust = async (direction, control) => {
                  const storageKey = `gurps-easy:secondary-adjustment:${character.id}:${statKey}:${direction}`;
                  control.disabled = true;
                  try {
                    const operationKey = getOrCreatePersistentIdempotencyKey(storageKey);
                    const result = await characterApi.adjustSecondaryCharacteristic(character.id, statKey, direction, operationKey);
                    const refreshed = await characterApi.get(character.id);
                    try { globalThis.localStorage?.removeItem(storageKey); } catch {}
                    character = refreshed;
                    draft.secondary_adjustments = structuredClone(refreshed.data.secondary_adjustments || {});
                    requestStatus.textContent = `${label}: ${result.previous_value} → ${result.new_value}.${direction > 0 ? ` Списано ${result.cost} CP.` : " CP не возвращаются."}${result.notification_count ? " Мастер уведомлён." : ""}`;
                    await refreshAccount();
                    refreshDerived();
                  } catch (error) {
                    requestStatus.textContent = errorText(error);
                  } finally {
                    control.disabled = false;
                  }
                };
                const controls = el("div", "character-advancement-controls");
                const increase = button(`+${stepLabel.replace("+","")} · ${pointCost} CP`, "button button-secondary character-advancement-increase");
                const decrease = button(`−${stepLabel.replace("+","")} · без возврата CP`, "button button-secondary character-advancement-decrease");
                increase.type = "button";
                decrease.type = "button";
                increase.addEventListener("click", () => adjust(1, increase));
                decrease.addEventListener("click", () => adjust(-1, decrease));
                controls.append(increase, decrease);
                item.append(controls);
              }
              derivedGrid.append(item);
            }
            cost.textContent = `Стоимость базовых характеристик: ${calculateAttributePointCost(values)} оч. Повышения вторичных характеристик оплачиваются из общего баланса CP; понижения не возвращают CP.`;
          } catch {
            derivedGrid.replaceChildren(el("p", "notice-error", "Не удалось рассчитать характеристики."));
            cost.textContent = "";
          }
        };
        Object.values(attributeInputs).forEach(input => input.addEventListener("input", refreshDerived));
        Object.values(adjustmentInputs).filter(input => typeof input.addEventListener === "function").forEach(input => input.addEventListener("input", refreshDerived));
        refreshDerived();
        content.append(derivedCard);
        if (manualAdjustments) content.append(manualAdjustments);
      } else if (["skills", "advantages", "disadvantages", "quirks", "perks", "equipment"].includes(activeTab)) {
        const config = {
          skills: { title: "Навыки", singular: "навык", description: "Укажите сложность и базовую характеристику. Автоматические default-ы, бонусы от талантов и ситуационные модификаторы пока не учитываются: покупайте здесь только навыки без применимого default. Повышение сразу списывает CP; понижение не возвращает очки." },
          advantages: { title: "Преимущества", singular: "преимущество", description: "Преимущества из каталога кампании покупаются сразу за CP. Понижение не возвращает очки. Свободные записи сохраняются как заметки без автоматической стоимости." },
          disadvantages: { title: "Недостатки", singular: "недостаток", description: "Добавление недостатка во время кампании не начисляет CP. Снятие (buy-off) оплачивается из общего баланса. Свободные записи сохраняются как заметки без автоматической стоимости." },
          quirks: { title: "Причуды", singular: "причуду", description: "Небольшие особенности характера и поведения. В GURPS 4e причуда обычно даёт −1 CP при создании персонажа; во время кампании добавление или удаление здесь фиксируется без автоматического изменения баланса CP." },
          perks: { title: "Перки", singular: "перк", description: "Небольшие преимущества GURPS 4e. Покупка из общей библиотеки доступна после создания персонажа; добавление начальных перков пока закрыто до реализации проверки стартового бюджета CP." },
          equipment: { title: "Снаряжение", singular: "предмет", description: "Укажите общую массу каждого предмета в фунтах. Если масса хотя бы одного предмета неизвестна, итоговая нагрузка не рассчитывается." }
        }[activeTab];
        const section = activeTab;
        content.append(el("p", "lead", config.description));
        const list = el("div", "character-entry-list");
        if (section === "skills" && libraryApi) {
          const libraryBox = el("section", "feature-card character-global-library-picker");
          libraryBox.append(el("strong", "", "Навыки из общей библиотеки"));
          const librarySearch = field(libraryBox, "globalSkillSearch", "Найти навык", { required: false, maxLength: 120 });
          const librarySelect = selectField(libraryBox, "globalSkillSelect", "Выберите навык", [["", "Введите запрос для поиска"]]);
          const libraryDescription = el("p", "campaign-status", "Выберите навык, чтобы увидеть его описание и параметры.");
          const addGlobalSkill = button("Добавить навык в лист", "button button-secondary");
          addGlobalSkill.type = "button";
          addGlobalSkill.disabled = true;
          let globalSkills = [];
          let selectedGlobalSkill = null;
          const refreshGlobalSkills = async () => {
            try {
              globalSkills = await libraryApi.list({ type: "skill", search: librarySearch.value });
              librarySelect.replaceChildren();
              librarySelect.append(new Option(globalSkills.length ? "Выберите навык…" : "Ничего не найдено", ""));
              for (const skill of globalSkills) librarySelect.append(new Option(skill.name, skill.id));
              selectedGlobalSkill = null;
              libraryDescription.textContent = globalSkills.length
                ? `Найдено: ${globalSkills.length}. Выберите запись для просмотра.`
                : "По запросу ничего не найдено.";
              addGlobalSkill.disabled = true;
            } catch (error) {
              libraryDescription.textContent = `Не удалось загрузить общую библиотеку: ${errorText(error)}`;
              addGlobalSkill.disabled = true;
            }
          };
          librarySearch.addEventListener("change", refreshGlobalSkills);
          librarySelect.addEventListener("change", () => {
            selectedGlobalSkill = globalSkills.find(item => item.id === librarySelect.value) || null;
            if (!selectedGlobalSkill) {
              libraryDescription.textContent = "Выберите навык.";
              addGlobalSkill.disabled = true;
              return;
            }
            const rules = selectedGlobalSkill.rules_data || {};
            const difficultyLabels = { easy: "Лёгкий", average: "Средний", hard: "Трудный", very_hard: "Очень трудный" };
            const attributeLabels = { st: "ST", dx: "DX", iq: "IQ", ht: "HT", will: "Will", per: "Per" };
            libraryDescription.textContent = [
              selectedGlobalSkill.summary, selectedGlobalSkill.description,
              rules.difficulty ? `Сложность: ${difficultyLabels[rules.difficulty] || rules.difficulty}` : "Сложность не задана",
              rules.attribute ? `База: ${attributeLabels[rules.attribute] || rules.attribute}` : "Базовая характеристика не задана",
              selectedGlobalSkill.source, selectedGlobalSkill.source_page
            ].filter(Boolean).join(" · ");
            addGlobalSkill.disabled = !["easy", "average", "hard", "very_hard"].includes(rules.difficulty)
              || !["st", "dx", "iq", "ht", "will", "per"].includes(rules.attribute);
          });
          addGlobalSkill.addEventListener("click", () => {
            if (!selectedGlobalSkill) return;
            if (draft.skills.some(item => item.library_entry_id === selectedGlobalSkill.id)) {
              libraryDescription.textContent = "Этот навык уже добавлен в лист.";
              return;
            }
            const rules = selectedGlobalSkill.rules_data || {};
            draft.skills.push({
              id: globalThis.crypto?.randomUUID?.() || `skill-${Date.now()}`,
              library_entry_id: selectedGlobalSkill.id,
              name: selectedGlobalSkill.name,
              notes: selectedGlobalSkill.summary || "",
              difficulty: rules.difficulty,
              attribute: rules.attribute,
              points: 0,
              progression_locked: true,
              source: selectedGlobalSkill.source || "Общая библиотека"
            });
            dirty = true;
            status.textContent = "Навык добавлен в черновик. Сохраните лист, чтобы начать развитие за CP.";
            renderEntries();
          });
          libraryBox.append(librarySearch, librarySelect, libraryDescription, addGlobalSkill);
          content.append(libraryBox);
          refreshGlobalSkills();
        }
        let globalTraitCatalog = [];
        let globalTraitCatalogPromise = null;
        let catalogSelect = null;
        let catalogAddButton = null;
        let modifierPicker = null;
        const selectedCatalogTrait = () => globalTraitCatalog.find(item => item.id === catalogSelect?.value) || null;
        const refreshModifierPicker = () => {
          if (!modifierPicker) return;
          const selectedTrait = selectedCatalogTrait();
          modifierPicker.replaceChildren();
          if (!selectedTrait) {
            modifierPicker.append(el("p", "campaign-status", "Выберите черту из общей библиотеки."));
            if (catalogAddButton) catalogAddButton.disabled = true;
            return;
          }
          modifierPicker.append(el("strong", "", selectedTrait.name));
          if (selectedTrait.summary) modifierPicker.append(el("p", "campaign-status", selectedTrait.summary));
          if (selectedTrait.description) modifierPicker.append(el("p", "", selectedTrait.description));
          modifierPicker.append(el("p", "campaign-status",
            `Стоимость: ${selectedTrait.cost_mode === "fixed" ? "фиксированная" : "за уровень"} · ${selectedTrait.base_cost} CP · максимум уровней: ${selectedTrait.max_level}`));
          if (selectedTrait.source) modifierPicker.append(el("p", "campaign-status", `Источник: ${selectedTrait.source} ${selectedTrait.source_page || ""}`));
          if (catalogAddButton) {
            catalogAddButton.disabled = creating || !characterApi.adjustGlobalTrait;
            catalogAddButton.textContent = section === "advantages" ? "Добавить преимущество" : "Добавить недостаток";
          }
        };
        if (section === "advantages" || section === "disadvantages") {
          const entryType = section === "advantages" ? "advantage" : "disadvantage";
          const catalogBox = el("div", "feature-card character-trait-catalog-picker");
          catalogBox.append(el("strong", "", "Общая библиотека"));
          const traitSearch = field(catalogBox, "globalTraitSearch", "Найти черту", { required: false, maxLength: 120 });
          catalogSelect = selectField(catalogBox, "catalogTrait", "Выберите черту", [["", "Введите запрос для поиска"]]);
          modifierPicker = el("div", "character-trait-modifier-picker");
          catalogSelect.addEventListener("change", refreshModifierPicker);
          const refreshGlobalTraits = async () => {
            try {
              // Full status set is used only to decide whether already-owned traits
              // are archived. The searchable picker remains limited to active entries.
              if (!globalTraitCatalogPromise) {
                globalTraitCatalogPromise = libraryApi.list({ type: entryType, includeArchived: true });
              }
              const [allTraits, visibleTraits] = await Promise.all([
                globalTraitCatalogPromise,
                libraryApi.list({ type: entryType, search: traitSearch.value })
              ]);
              globalTraitCatalog = allTraits;
              catalogSelect.replaceChildren(new Option(visibleTraits.length ? "Выберите черту…" : "Ничего не найдено", ""));
              for (const trait of visibleTraits) {
                const cost = trait.base_cost === null ? "стоимость не задана" : `${trait.base_cost} CP${trait.cost_mode === "per_level" ? "/уровень" : ""}`;
                catalogSelect.append(new Option(`${trait.name} · ${cost}`, trait.id));
              }
              refreshModifierPicker();
            } catch (error) {
              globalTraitCatalogPromise = null;
              modifierPicker.replaceChildren(el("p", "notice-error", `Не удалось загрузить общую библиотеку: ${errorText(error)}`));
              if (catalogAddButton) catalogAddButton.disabled = true;
            }
          };          traitSearch.addEventListener("change", refreshGlobalTraits);
          modifierPicker.append(el("p", "campaign-status", "Выберите черту для просмотра описания и стоимости."));
          catalogAddButton = button(section === "advantages" ? "Добавить преимущество" : "Добавить недостаток", "button button-secondary");
          catalogAddButton.type = "button";
          catalogAddButton.disabled = true;
          if (creating) catalogBox.append(el("p", "campaign-status", "Сначала создайте персонажа, затем добавляйте оплачиваемые черты."));
          catalogAddButton.addEventListener("click", async () => {
            const selected = selectedCatalogTrait();
            if (!selected || !character || dirty) {
              status.textContent = dirty ? "Сначала сохраните изменения листа." : "Сначала выберите черту.";
              return;
            }
            catalogAddButton.disabled = true;
            const storageKey = `gurps-easy:global-trait-adjustment:${character.id}:${selected.id}:1`;
            try {
              const operationKey = getOrCreatePersistentIdempotencyKey(storageKey);
              const result = await characterApi.adjustGlobalTrait(character.id, selected.id, 1, operationKey);
              const refreshed = await characterApi.get(character.id);
              try { globalThis.localStorage?.removeItem(storageKey); } catch {}
              character = refreshed;
              Object.assign(draft, structuredClone(refreshed.data));
              status.textContent = `${result.trait_name}: добавлено. ${result.cost ? `Списано ${result.cost} CP.` : "CP не списываются."}${result.notification_count ? " Мастер уведомлён." : ""}`;
              await refreshAccount();
              renderEntries();
              await refreshTraitHistory();
            } catch (error) {
              status.textContent = errorText(error);
            } finally {
              refreshModifierPicker();
            }
          });
          catalogBox.append(catalogSelect, modifierPicker, catalogAddButton);
          content.append(catalogBox);
          refreshGlobalTraits();
        }
        if (section === "quirks" && libraryApi) {
          const box = el("section", "feature-card character-global-library-picker");
          box.append(el("strong", "", "Причуды из общей библиотеки"));
          const search = field(box, "globalQuirkSearch", "Найти причуду", { required: false, maxLength: 120 });
          const select = selectField(box, "globalQuirkSelect", "Выберите причуду", [["", "Введите запрос для поиска"]]);
          const description = el("p", "campaign-status", "Причуды — небольшие особенности характера и поведения.");
          const add = button("Добавить причуду в лист", "button button-secondary");
          add.type = "button";
          add.disabled = true;
          let entries = [];
          let selected = null;
          const refresh = async () => {
            try {
              entries = await libraryApi.list({ type: "quirk", search: search.value });
              select.replaceChildren(new Option(entries.length ? "Выберите причуду…" : "Ничего не найдено", ""));
              for (const entry of entries) select.append(new Option(entry.name, entry.id));
              selected = null;
              add.disabled = true;
              description.textContent = entries.length ? `Найдено: ${entries.length}. Выберите запись.` : "По запросу ничего не найдено.";
            } catch (error) {
              description.textContent = `Не удалось загрузить причуды: ${errorText(error)}`;
              add.disabled = true;
            }
          };
          search.addEventListener("change", refresh);
          select.addEventListener("change", () => {
            selected = entries.find(entry => entry.id === select.value) || null;
            description.textContent = selected
              ? [selected.summary, selected.description, selected.source, selected.source_page].filter(Boolean).join(" · ")
              : "Выберите причуду.";
            add.disabled = !selected;
          });
          add.addEventListener("click", () => {
            if (!selected || draft.quirks.some(item => item.library_entry_id === selected.id)) return;
            draft.quirks.push({
              id: globalThis.crypto?.randomUUID?.() || `quirk-${Date.now()}`,
              library_entry_id: selected.id, name: selected.name,
              notes: selected.summary || "", source: selected.source || "Общая библиотека"
            });
            dirty = true;
            status.textContent = "Причуда добавлена. Сохраните лист персонажа.";
            renderEntries();
          });
          box.append(search, select, description, add);
          content.append(box);
          refresh();
        }
        const inventorySummary = section === "equipment" ? el("p", "inventory-summary campaign-status") : null;
        const filters = el("div", "character-entry-filters");
        const searchInput = field(filters, "entrySearch", "Поиск по названию и заметкам", { required: false });
        const kindFilter = section === "equipment"
          ? selectField(filters, "entryKindFilter", "Тип", [["all", "Все типы"], ["item", "Предметы"], ["weapon", "Оружие"], ["armor", "Броня"], ["tool", "Инструменты"], ["consumable", "Расходуемое"]])
          : null;
        const carriedFilter = section === "equipment"
          ? selectField(filters, "entryCarriedFilter", "Размещение", [["all", "Всё"], ["carried", "При себе"], ["stowed", "На хранении"]])
          : null;
        const sortFilter = section === "equipment"
          ? selectField(filters, "entrySort", "Сортировка", [["name", "По названию"], ["kind", "По типу"], ["quantity-desc", "По количеству"], ["weight-asc", "По массе"]])
          : null;
        const editor = el("form", "auth-form character-entry-form");
        editor.hidden = true;
        const nameInput = field(editor, "entryName", "Название", { maxLength: 200 });
        const notesInput = field(editor, "entryNotes", "Заметки", { required: false, maxLength: 2000, rows: 3 });
        const skillDifficultyInput = section === "skills"
          ? selectField(editor, "skillDifficulty", "Сложность навыка", [
            ["easy", "Лёгкий (E)"], ["average", "Средний (A)"],
            ["hard", "Сложный (H)"], ["very_hard", "Очень сложный (VH)"]
          ])
          : null;
        const skillAttributeInput = section === "skills"
          ? selectField(editor, "skillAttribute", "Базовая характеристика", [
            ["dx", "ЛОВ (DX)"], ["iq", "ИНТ (IQ)"], ["st", "СИЛ (ST)"], ["ht", "ЗДР (HT)"], ["will", "Воля"], ["per", "Восприятие"]
          ])
          : null;
        const kindInput = section === "equipment"
          ? selectField(editor, "entryKind", "Тип предмета", [["item", "Предмет"], ["weapon", "Оружие"], ["armor", "Броня"], ["tool", "Инструмент"], ["consumable", "Расходуемый предмет"]])
          : null;
        const quantityInput = section === "equipment"
          ? field(editor, "entryQuantity", "Количество", { type: "number", required: false, value: "1" })
          : null;
        const equippedInput = section === "equipment" ? document.createElement("input") : null;
        const weaponFields = section === "equipment" ? Object.fromEntries([
          ["damage", "Урон"], ["reach", "Дистанция"], ["parry", "Парирование"], ["accuracy", "Точность"],
          ["range", "Дальность"], ["rateOfFire", "Скорострельность"], ["shots", "Боезапас"],
          ["bulk", "Громоздкость"], ["requiredST", "Требуемая ST"]
        ].map(([key, label]) => [key, field(editor, `weapon_${key}`, label, { required: false })])) : null;
        const armorFields = section === "equipment" ? Object.fromEntries([
          ["dr", "DR"], ["locations", "Защищаемые зоны"], ["notes", "Примечания к броне"]
        ].map(([key, label]) => [key, field(editor, `armor_${key}`, label, { required: false })])) : null;
        const weaponGroup = section === "equipment" ? el("fieldset", "equipment-detail-group") : null;
        const armorGroup = section === "equipment" ? el("fieldset", "equipment-detail-group") : null;
        if (weaponGroup) {
          weaponGroup.append(el("legend", "", "Параметры оружия"));
          Object.values(weaponFields).forEach(input => weaponGroup.append(input.closest(".form-field")));
          weaponGroup.hidden = true;
          editor.append(weaponGroup);
        }
        if (armorGroup) {
          armorGroup.append(el("legend", "", "Параметры брони"));
          Object.values(armorFields).forEach(input => armorGroup.append(input.closest(".form-field")));
          armorGroup.hidden = true;
          editor.append(armorGroup);
        }
        if (equippedInput) {
          equippedInput.type = "checkbox";
          equippedInput.name = "entryEquipped";
          const label = el("label", "form-field");
          label.append(equippedInput, el("span", "", "Экипировано"));
          editor.append(label);
        }
        if (quantityInput) { quantityInput.min = "1"; quantityInput.max = "100000"; quantityInput.step = "1"; }
        kindInput?.addEventListener("change", () => {
          if (weaponGroup) weaponGroup.hidden = kindInput.value !== "weapon";
          if (armorGroup) armorGroup.hidden = kindInput.value !== "armor";
        });
        const weightInput = section === "equipment"
          ? field(editor, "entryWeight", "Общая масса всей записи (фунты)", { type: "number", required: false })
          : null;
        if (weightInput) { weightInput.min = "0"; weightInput.step = "0.1"; }
        const carriedInput = section === "equipment" ? document.createElement("input") : null;
        if (carriedInput) {
          carriedInput.type = "checkbox";
          carriedInput.name = "entryCarried";
          carriedInput.checked = true;
          carriedInput.defaultChecked = true;
          carriedInput.disabled = !canEdit;
          const carriedLabel = el("label", "form-field");
          carriedLabel.append(carriedInput, el("span", "", "Персонаж несёт этот предмет"));
          editor.append(carriedLabel);
        }
        const submitEntry = button("Сохранить запись");
        const cancelEntry = el("button", "button button-secondary", "Отмена");
        cancelEntry.type = "button";
        editor.append(submitEntry, cancelEntry);
        let editingId = null;
        let refreshTraitHistory = async () => {};
        const newId = () => globalThis.crypto?.randomUUID?.()
          || `entry-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
        const renderEntries = () => {
          list.replaceChildren();
          if (inventorySummary) {
            const summary = summarizeInventory(draft[section]);
            inventorySummary.textContent = `${summary.entries} записей · ${summary.units} единиц · при себе: ${summary.carriedUnits} · на хранении: ${summary.stowedUnits}`;
          }
          const filteredEntries = filterInventoryEntries(draft[section], {
            query: searchInput.value,
            kind: kindFilter?.value || "all",
            carried: carriedFilter?.value || "all"
          });
          const visibleEntries = sortFilter
            ? sortInventoryEntries(filteredEntries, sortFilter.value)
            : filteredEntries;
          if (!draft[section].length) list.append(el("p", "empty-state", "Пока записей нет."));
          else if (!visibleEntries.length) list.append(el("p", "empty-state", "По заданным условиям ничего не найдено."));
          for (const entry of visibleEntries) {
            const row = el("article", "feature-card character-entry-card");
            const title = el("h3", "", entry.name);
            row.append(title);
            if (entry.notes) row.append(el("p", "", entry.notes));
            if (section === "skills") {
              const points = Number.isInteger(entry.points) ? entry.points : 0;
              const configured = ["easy", "average", "hard", "very_hard"].includes(entry.difficulty)
                && ["st", "dx", "iq", "ht", "will", "per"].includes(entry.attribute);
              if (configured) {
                const difficultyLabel = ({ easy: "E", average: "A", hard: "H", very_hard: "VH" })[entry.difficulty];
                const attributeLabel = ({ st: "ST", dx: "DX", iq: "IQ", ht: "HT", will: "Воля", per: "Восприятие" })[entry.attribute];
                const skillAdjustments = Object.fromEntries(
                  ["hp","fp","will","per","basicSpeed","basicMove"].map(key => [
                    key, (draft.secondary_adjustments?.[key] || 0) + (draft.secondary_manual_adjustments?.[key] || 0)
                  ])
                );
                const skillLevel = calculateSkillLevel(draft.attributes, entry.attribute, entry.difficulty, points, skillAdjustments);
                const relative = skillLevel?.relativeLevel;
                const levelText = relative === null ? "не изучен" : `${attributeLabel}${relative >= 0 ? "+" : ""}${relative} = ${skillLevel.level}`;
                row.append(el("p", "campaign-status", `${difficultyLabel} · ${attributeLabel} · стоимость текущего уровня: ${points} CP · уровень ${levelText}`));
                if (character?.owner_id === user.id && characterApi.adjustSkill) {
                  const controls = el("div", "character-advancement-controls");
                  const increase = button(`+ уровень · ${calculateNextSkillPoints(points, 1) - points} CP`, "button button-secondary character-attribute-purchase");
                  const decrease = button("− уровень · без возврата CP", "button button-secondary character-attribute-decrease");
                  increase.type = "button";
                  decrease.type = "button";
                  decrease.disabled = points === 0;
                  increase.disabled = points >= 10000;
                  const adjustSkill = async (direction, control) => {
                    if (dirty) {
                      notice(panel, "Сначала сохраните изменения листа, затем покупайте или понижайте навык.", "info");
                      return;
                    }
                    control.disabled = true;
                    status.textContent = direction > 0 ? `Повышаем навык «${entry.name}»…` : `Понижаем навык «${entry.name}»…`;
                    const storageKey = `gurps-easy:skill-adjustment:${character.id}:${entry.id}:${direction}`;
                    try {
                      const operationKey = getOrCreatePersistentIdempotencyKey(storageKey);
                      const result = await characterApi.adjustSkill(
                        character.id, entry.id, direction, entry.difficulty, entry.attribute, operationKey
                      );
                      const refreshed = await characterApi.get(character.id);
                      try { globalThis.localStorage?.removeItem(storageKey); } catch {}
                      character = refreshed;
                      Object.assign(draft, structuredClone(refreshed.data));
                      status.textContent = `${entry.name}: ${result.previous_level ?? "—"} → ${result.new_level ?? "не изучен"}.${direction > 0 ? ` Списано ${result.cost} CP.` : " CP не возвращаются."}${result.notification_count ? " Мастер уведомлён." : ""}`;
                      await refreshAccount();
                      renderEntries();
                    } catch (error) {
                      status.textContent = errorText(error);
                      control.disabled = false;
                    }
                  };
                  increase.addEventListener("click", () => adjustSkill(1, increase));
                  decrease.addEventListener("click", () => adjustSkill(-1, decrease));
                  controls.append(increase, decrease);
                  row.append(controls);
                }
              } else {
                row.append(el("p", "campaign-status", "Не настроен: выберите сложность и базовую характеристику через «Изменить»."));
              }
            }
            if (section === "advantages" || section === "disadvantages") {
              if (entry.catalog_id || entry.library_entry_id) {
                const level = Number.isInteger(entry.level) ? entry.level : 0;
                const pointValue = Number.isInteger(entry.points) ? entry.points : 0;
                const typeLabel = section === "advantages" ? "Преимущество" : "Недостаток";
                row.append(el("p", "campaign-status",
                  `${typeLabel} · уровень ${level} · ${pointValue > 0 ? "+" : ""}${pointValue} CP в стоимости персонажа`));
                if (section === "advantages" && Array.isArray(entry.modifiers) && entry.modifiers.length) {
                  row.append(el("p", "campaign-status",
                    `Модификаторы: ${entry.modifiers.map(item => `${item.name} (${item.percent > 0 ? "+" : ""}${item.percent}%)`).join(", ")} · итого ${entry.net_modifier_percent >= 0 ? "+" : ""}${entry.net_modifier_percent || 0}%`));
                }
                if (character?.owner_id === user.id && (characterApi.adjustGlobalTrait || characterApi.adjustTrait)) {
                  const controls = el("div", "character-advancement-controls");
                  const increasingCost = section === "advantages"
                    ? calculateModifiedTraitLevelCost(Number(entry.base_cost || 0), level,
                      level + 1, Number(entry.net_modifier_percent || 0)) : 0;
                  const decreasingCost = section === "disadvantages" ? Number(entry.base_cost || 0) : 0;
                  const increase = button(
                    section === "advantages" ? `+ уровень · ${increasingCost} CP` : "+ уровень · без начисления CP",
                    "button button-secondary character-attribute-purchase"
                  );
                  const decrease = button(
                    section === "disadvantages" ? `− уровень · buy-off ${decreasingCost} CP` : "− уровень · без возврата CP",
                    "button button-secondary character-attribute-decrease"
                  );
                  increase.type = "button"; decrease.type = "button";
                  const catalogDefinition = entry.library_entry_id
                    ? globalTraitCatalog.find(item => item.id === entry.library_entry_id)
                    : traitCatalog.find(item => item.id === entry.catalog_id);
                  increase.disabled = entry.library_entry_id
                    ? isGlobalTraitIncreaseDisabled(entry, catalogDefinition, level)
                    : !catalogDefinition || Boolean(catalogDefinition.archived_at)
                      || (entry.cost_mode === "fixed" && level > 0)
                      || (Number.isInteger(catalogDefinition.max_level) && level >= catalogDefinition.max_level);
                  decrease.disabled = level === 0;
                  const adjustTrait = async (direction, control) => {
                    if (dirty) {
                      status.textContent = "Сначала сохраните изменения листа, затем меняйте черту.";
                      return;
                    }
                    control.disabled = true;
                    const traitId = entry.library_entry_id || entry.catalog_id;
                    const storageKey = `gurps-easy:trait-adjustment:${character.id}:${traitId}:${direction}`;
                    try {
                      const operationKey = getOrCreatePersistentIdempotencyKey(storageKey);
                      const result = entry.library_entry_id
                        ? await characterApi.adjustGlobalTrait(character.id, entry.library_entry_id, direction, operationKey)
                        : await characterApi.adjustTrait(character.id, entry.catalog_id, direction, operationKey,
                          Array.isArray(entry.modifier_ids) ? entry.modifier_ids : []);
                      const refreshed = await characterApi.get(character.id);
                      try { globalThis.localStorage?.removeItem(storageKey); } catch {}
                      character = refreshed;
                      Object.assign(draft, structuredClone(refreshed.data));
                      status.textContent = `${result.trait_name}: уровень ${result.previous_level} → ${result.new_level}.${result.cost ? ` Списано ${result.cost} CP.` : section === "disadvantages" && direction === 1 ? " CP не начислены." : " CP не возвращаются."}${result.notification_count ? " Мастер уведомлён." : ""}`;
                      await refreshAccount();
                      renderEntries();
                      await refreshTraitHistory();
                    } catch (error) {
                      status.textContent = errorText(error);
                      control.disabled = false;
                    }
                  };
                  increase.addEventListener("click", () => adjustTrait(1, increase));
                  decrease.addEventListener("click", () => adjustTrait(-1, decrease));
                  controls.append(increase, decrease);
                  row.append(controls);
                }
              } else {
                row.append(el("p", "campaign-status", "Свободная запись: не связана с каталогом, стоимость CP не рассчитывается."));
              }
            }
            if (section === "equipment") {
              row.append(el("span", "campaign-status", ({ item: "Предмет", weapon: "Оружие", armor: "Броня", tool: "Инструмент", consumable: "Расходуемое" })[entry.kind] || "Предмет"));
              row.append(el("p", "campaign-status", `Количество: ${entry.quantity ?? 1}`));
              if (entry.equipped) row.append(el("p", "campaign-status", "Экипировано"));
              if (entry.kind === "weapon" && entry.weapon) row.append(el("p", "campaign-status", [entry.weapon.damage && `Урон ${entry.weapon.damage}`, entry.weapon.reach && `Дистанция ${entry.weapon.reach}`, entry.weapon.parry && `Парирование ${entry.weapon.parry}`, entry.weapon.accuracy && `Точность ${entry.weapon.accuracy}`].filter(Boolean).join(" · ")));
              if (entry.kind === "armor" && entry.armor) row.append(el("p", "campaign-status", [entry.armor.dr && `DR ${entry.armor.dr}`, entry.armor.locations && `Зоны: ${entry.armor.locations}`].filter(Boolean).join(" · ")));
              row.append(el("p", "campaign-status", entry.weight === undefined
                ? "Масса не указана"
                : `Масса: ${entry.weight} фунт.`));
              row.append(el("p", "campaign-status", entry.carried === false
                ? "На хранении · не влияет на нагрузку"
                : "Персонаж несёт · учитывается в нагрузке"));
            }
            const removableGlobalQuirk = section === "quirks" && Boolean(entry.library_entry_id);
            if (canEdit && ((!entry.catalog_id && !entry.library_entry_id) || removableGlobalQuirk)) {
              const actions = el("div", "home-actions");
              if (!removableGlobalQuirk) {
                const quickSection = section === "skills" ? "skills" : section === "equipment" && entry.kind === "weapon" ? "weapons" : null;
                if (quickSection) {
                  const isPinned = draft.combat.quick_access[quickSection].includes(entry.id);
                  const pin = el("button", "button button-secondary", isPinned ? "Убрать из быстрого доступа" : "В быстрый доступ");
                  pin.type = "button";
                  pin.disabled = !isPinned && section === "equipment" && entry.carried === false;
                  pin.addEventListener("click", () => {
                    const ids = draft.combat.quick_access[quickSection];
                    draft.combat.quick_access[quickSection] = isPinned ? ids.filter(id => id !== entry.id) : [...ids, entry.id];
                    markDirty();
                    renderEntries();
                  });
                  actions.append(pin);
                }
                const edit = el("button", "button button-secondary", "Изменить");
                edit.type = "button";
                edit.addEventListener("click", () => {
                  editingId = entry.id;
                  nameInput.value = entry.name;
                  notesInput.value = entry.notes;
                  if (skillDifficultyInput) {
                    skillDifficultyInput.value = entry.difficulty || "easy";
                    skillDifficultyInput.disabled = entry.progression_locked === true;
                  }
                  if (skillAttributeInput) {
                    skillAttributeInput.value = entry.attribute || "dx";
                    skillAttributeInput.disabled = entry.progression_locked === true;
                  }
                  if (kindInput) kindInput.value = entry.kind || "item";
                  if (quantityInput) quantityInput.value = String(entry.quantity ?? 1);
                  if (equippedInput) equippedInput.checked = entry.equipped === true;
                  if (weaponFields) for (const [key, input] of Object.entries(weaponFields)) input.value = entry.weapon?.[key] || "";
                  if (armorFields) for (const [key, input] of Object.entries(armorFields)) input.value = entry.armor?.[key] || "";
                  if (weaponGroup) weaponGroup.hidden = entry.kind !== "weapon";
                  if (armorGroup) armorGroup.hidden = entry.kind !== "armor";
                  if (weightInput) weightInput.value = entry.weight === undefined ? "" : String(entry.weight);
                  if (carriedInput) carriedInput.checked = entry.carried !== false;
                  submitEntry.textContent = "Сохранить изменения";
                  editor.hidden = false;
                  nameInput.focus();
                });
                actions.append(edit);
              }
              const remove = el("button", "button button-secondary", "Удалить");
              remove.type = "button";
              remove.addEventListener("click", () => {
                const references = getCharacterReferenceLabels(draft, section, entry.id);
                const prompt = references.length
                  ? `Удаление «${entry.name}» очистит связи: ${references.join(", ")}. Продолжить?`
                  : `Удалить запись «${entry.name}»?`;
                if (!globalThis.confirm(prompt)) return;
                const next = removeCharacterEntryAndReferences(draft, section, entry.id);
                Object.assign(draft, next);
                markDirty();
                renderEntries();
              });
              actions.append(remove);
              row.append(actions);
            }
            list.append(row);
          }
        };
        if (section === "perks") {
          if (creating) {
            content.append(el("p", "campaign-status", "Начальные перки пока нельзя добавить: проверка стартового бюджета CP ещё не реализована."));
          } else if (character.owner_id === user.id && libraryApi && characterApi.purchaseGlobalPerk) {
            const box = el("section", "feature-card character-global-library-picker");
            box.append(el("strong", "", "Покупка перка из общей библиотеки"));
            const search = field(box, "globalPerkSearch", "Найти перк", { required: false, maxLength: 120 });
            const select = selectField(box, "globalPerkSelect", "Выберите перк", [["", "Введите запрос для поиска"]]);
            const costLabel = el("label", "form-field");
            costLabel.append(el("span", "", "Стоимость покупки, CP"));
            const costInput = document.createElement("input");
            costInput.type = "number"; costInput.min = "1"; costInput.max = "1000"; costInput.step = "1"; costInput.value = "1";
            costLabel.append(costInput);
            const description = el("p", "campaign-status", "Найдите перк и проверьте его стоимость.");
            const buy = button("Купить перк", "button button-secondary");
            buy.type = "button"; buy.disabled = true;
            let entries = []; let selected = null; let purchasing = false;
            const refresh = async () => {
              try {
                entries = await libraryApi.list({ type: "perk", search: search.value });
                select.replaceChildren(new Option(entries.length ? "Выберите перк…" : "Ничего не найдено", ""));
                for (const entry of entries) select.append(new Option(entry.name, entry.id));
                selected = null; buy.disabled = true;
                description.textContent = entries.length ? `Найдено: ${entries.length}. Выберите запись.` : "По запросу ничего не найдено.";
              } catch (error) {
                description.textContent = `Не удалось загрузить перки: ${errorText(error)}`;
                buy.disabled = true;
              }
            };
            search.addEventListener("change", refresh);
            select.addEventListener("change", () => {
              selected = entries.find(entry => entry.id === select.value) || null;
              const range = selected?.rules_data?.cost;
              const fixed = selected?.cost_mode === "fixed" ? Number(selected.base_cost) : null;
              const min = fixed ?? Number(range?.min ?? 1);
              const max = fixed ?? Number(range?.max ?? min);
              costInput.min = String(min); costInput.max = String(max); costInput.value = String(min);
              costInput.disabled = !selected || min === max;
              description.textContent = selected
                ? [selected.summary, selected.description, selected.source, selected.source_page].filter(Boolean).join(" · ") + ` · Стоимость: ${min === max ? min : min + "–" + max} CP`
                : "Выберите перк.";
              buy.disabled = !selected;
            });
            buy.addEventListener("click", async () => {
              if (!selected || purchasing) return;
              const cost = Number(costInput.value);
              if (!Number.isInteger(cost) || cost < Number(costInput.min) || cost > Number(costInput.max)) {
                description.textContent = "Укажите целую стоимость в разрешённом диапазоне.";
                return;
              }
              purchasing = true; buy.disabled = true; buy.textContent = "Покупаем…";
              try {
                const storageKey = `gurps-easy:perk-purchase:${character.id}:${selected.id}:${cost}`;
                const key = getOrCreatePersistentIdempotencyKey(storageKey);
                const result = await characterApi.purchaseGlobalPerk(character.id, selected.id, cost, key);
                character = await characterApi.get(character.id);
                draft.perks = structuredClone(character.data.perks || []);
                try { globalThis.localStorage?.removeItem(storageKey); } catch {}
                description.textContent = `Перк «${result.perk_name || selected.name}» куплен за ${result.cost} CP. Остаток: ${result.available} CP.`;
                status.textContent = "Покупка перка сохранена сервером.";
                renderEntries();
              } catch (error) {
                description.textContent = `Не удалось купить перк: ${errorText(error)}`;
              } finally {
                purchasing = false; buy.disabled = !selected; buy.textContent = "Купить перк";
              }
            });
            box.append(search, select, costLabel, description, buy);
            content.append(box);
            refresh();
          } else if (!creating) {
            content.append(el("p", "campaign-status", "Перки доступны только владельцу персонажа и мастеру."));
          }
          for (const perk of draft.perks) {
            const row = el("article", "feature-card character-entry-card");
            row.append(el("h3", "", perk.name));
            if (perk.notes) row.append(el("p", "", perk.notes));
            if (Number.isInteger(perk.cost)) row.append(el("p", "campaign-status", `Стоимость: ${perk.cost} CP`));
            if (perk.library_entry_id) row.append(el("p", "campaign-status", `Запись библиотеки: ${perk.library_entry_id}`));
            list.append(row);
          }
          if (!draft.perks.length) list.append(el("p", "empty-state", "У персонажа пока нет перков."));
          content.append(list);
          return;
        }
        const addEntry = el("button", "button button-primary", `Добавить ${config.singular}`);
        if (section === "perks") addEntry.hidden = true;
        addEntry.type = "button";
        addEntry.addEventListener("click", () => {
          editingId = null;
          editor.reset();
          if (skillDifficultyInput) skillDifficultyInput.disabled = false;
          if (skillAttributeInput) skillAttributeInput.disabled = false;
          submitEntry.textContent = "Добавить запись";
          editor.hidden = false;
          nameInput.focus();
        });
        cancelEntry.addEventListener("click", () => {
          editor.hidden = true;
          editingId = null;
          editor.reset();
          if (skillDifficultyInput) skillDifficultyInput.disabled = false;
          if (skillAttributeInput) skillAttributeInput.disabled = false;
        });
        editor.addEventListener("submit", event => {
          event.preventDefault();
          const name = nameInput.value.trim();
          const notes = notesInput.value.trim();
          const kind = kindInput?.value || "item";
          const quantity = quantityInput ? Number(quantityInput.value || 1) : 1;
          const weight = weightInput && weightInput.value.trim() !== "" ? Number(weightInput.value) : undefined;
          const carried = carriedInput ? carriedInput.checked : true;
          const weapon = weaponFields ? Object.fromEntries(Object.entries(weaponFields).map(([key, input]) => [key, input.value.trim()]).filter(([, value]) => value)) : null;
          const armor = armorFields ? Object.fromEntries(Object.entries(armorFields).map(([key, input]) => [key, input.value.trim()]).filter(([, value]) => value)) : null;
          if (quantityInput && (!Number.isInteger(quantity) || quantity < 1 || quantity > 100000)) {
            quantityInput.setCustomValidity("Количество должно быть целым числом от 1 до 100000.");
            quantityInput.reportValidity();
            return;
          }
          if (quantityInput) quantityInput.setCustomValidity("");
          if (weightInput && weightInput.value.trim() !== "" && (!Number.isFinite(weight) || weight < 0)) {
            weightInput.setCustomValidity("Масса должна быть неотрицательным числом в фунтах.");
            weightInput.reportValidity();
            return;
          }
          if (weightInput) weightInput.setCustomValidity("");
          if (!name) { nameInput.setCustomValidity("Укажите название."); nameInput.reportValidity(); return; }
          nameInput.setCustomValidity("");
          if (editingId) {
            const target = draft[section].find(item => item.id === editingId);
            if (target) {
              target.name = name; target.notes = notes;
              if (skillDifficultyInput && target.progression_locked !== true) {
                target.difficulty = skillDifficultyInput.value;
                target.attribute = skillAttributeInput.value;
                target.points = 0;
              }
              if (quantityInput) target.quantity = quantity;
              if (kindInput) target.kind = kind;
              if (equippedInput) target.equipped = equippedInput.checked;
              if (kind === "weapon" && Object.keys(weapon || {}).length) target.weapon = weapon; else delete target.weapon;
              if (kind === "armor" && Object.keys(armor || {}).length) target.armor = armor; else delete target.armor;
              if (weightInput) {
                if (weight === undefined) delete target.weight;
                else target.weight = weight;
              }
              if (carriedInput) target.carried = carried;
            }
          } else {
            const entry = { id: newId(), name, notes };
            if (skillDifficultyInput) {
              entry.difficulty = skillDifficultyInput.value;
              entry.attribute = skillAttributeInput.value;
              entry.points = 0;
            }
            if (quantityInput) entry.quantity = quantity;
            if (kindInput) entry.kind = kind;
            if (equippedInput) entry.equipped = equippedInput.checked;
            if (kind === "weapon" && Object.keys(weapon || {}).length) entry.weapon = weapon;
            if (kind === "armor" && Object.keys(armor || {}).length) entry.armor = armor;
            if (weightInput && weight !== undefined) entry.weight = weight;
            if (carriedInput) entry.carried = carried;
            draft[section].push(entry);
          }
          markDirty();
          editor.hidden = true;
          editingId = null;
          editor.reset();
          if (skillDifficultyInput) skillDifficultyInput.disabled = false;
          if (skillAttributeInput) skillAttributeInput.disabled = false;
          renderEntries();
        });
        searchInput.addEventListener("input", renderEntries);
        kindFilter?.addEventListener("change", renderEntries);
        carriedFilter?.addEventListener("change", renderEntries);
        sortFilter?.addEventListener("change", renderEntries);
        if (canEdit) content.append(addEntry, editor);
        if (inventorySummary) content.append(inventorySummary);
        content.append(filters, list);
        if ((section === "advantages" || section === "disadvantages")
          && character && (character.owner_id === user.id || canManage) && characterApi.listTraitHistory) {
          const historyDetails = el("details", "character-trait-history");
          const historySummary = el("summary", "", "История изменений преимуществ и недостатков");
          const historyList = el("div", "character-trait-history-list");
          historyDetails.append(historySummary, historyList);
          let historyLoading = false;
          refreshTraitHistory = async () => {
            if (historyLoading) return;
            historyLoading = true;
            historyList.replaceChildren(el("p", "loading-state", "Загружаем историю…"));
            try {
              const entries = await characterApi.listTraitHistory(character.id, 100);
              historyList.replaceChildren();
              if (!entries.length) historyList.append(el("p", "empty-state", "Изменений пока нет."));
              for (const item of entries) {
                const row = el("article", "character-trait-history-row");
                const advantage = item.trait_type === "advantage";
                const action = advantage
                  ? (item.direction > 0 ? "Покупка / повышение преимущества" : "Понижение преимущества")
                  : (item.direction > 0 ? "Добавление недостатка" : "Снятие недостатка");
                const costLabel = item.cp_cost
                  ? `−${item.cp_cost} CP`
                  : !advantage && item.direction > 0 ? "без начисления CP" : "без возврата CP";
                const date = item.created_at ? new Date(item.created_at).toLocaleString("ru-RU") : "Время неизвестно";
                row.append(
                  el("strong", "", item.trait_name || "Черта"),
                  el("span", "campaign-status", `${action} · уровень ${item.previous_level} → ${item.new_level} · ${costLabel}`),
                  el("time", "", date)
                );
                if (Array.isArray(item.modifiers) && item.modifiers.length) {
                  row.append(el("p", "campaign-status",
                    `Модификаторы: ${item.modifiers.map(modifier => `${modifier.name} (${modifier.percent > 0 ? "+" : ""}${modifier.percent}%)`).join(", ")} · итого ${item.net_modifier_percent >= 0 ? "+" : ""}${item.net_modifier_percent}%`));
                }
                historyList.append(row);
              }
              historyDetails.dataset.loaded = "true";
            } catch (error) {
              historyDetails.dataset.loaded = "false";
              historyList.replaceChildren(el("p", "notice-error", errorText(error)));
            } finally {
              historyLoading = false;
            }
          };
          historySummary.addEventListener("click", () => {
            if (historyDetails.dataset.loaded !== "true" && historyDetails.dataset.loading !== "true") {
              historyDetails.dataset.loading = "true";
              void refreshTraitHistory().finally(() => { historyDetails.dataset.loading = "false"; });
            }
          });
          content.append(historyDetails);
        }
        renderEntries();
      } else if (activeTab === "combat") {
        content.append(el("p", "lead", "Базовые боевые показатели рассчитываются по GURPS 4e. Здесь отображаются значения до учёта оружия, брони, преимуществ и ситуационных модификаторов."));
        const grid = el("div", "character-derived-grid");
        try {
          const derived = calculateSecondaryCharacteristics(draft.attributes, draft.secondary_adjustments || {});
          const damage = calculateBasicDamage(draft.attributes.st);
          const equipment = summarizeEquipmentWeight(draft.equipment);
          for (const [label, value] of [
            ["Урон Thrust", damage.thrust],
            ["Урон Swing", damage.swing],
            ["Очки здоровья (HP)", derived.hp],
            ["Очки усталости (FP)", derived.fp],
            ["Базовая скорость", derived.basicSpeed],
            ["Базовое перемещение", derived.basicMove],
            ["Базовое уклонение", derived.dodge],
            ["Basic Lift", `${derived.basicLift} lb`],
            ["Масса на персонаже", equipment.isComplete ? `${equipment.totalWeight} lb` : `неполная · без массы у ${equipment.itemsWithoutWeight}`],
            ["Предметы на хранении", `${equipment.stowedItems} шт.`]
          ]) {
            const tile = el("article", "derived-stat");
            tile.append(el("span", "derived-stat-label", label), el("strong", "derived-stat-value", String(value)));
            grid.append(tile);
          }
        } catch {
          grid.append(el("p", "notice-error", "Не удалось рассчитать боевые показатели. Проверьте значения характеристик."));
        }
        content.append(grid);
        try {
          const derived = calculateSecondaryCharacteristics(draft.attributes);
          const equipment = summarizeEquipmentWeight(draft.equipment);
          if (equipment.isComplete) {
            const load = calculateEncumbrance({
              basicLift: derived.basicLift,
              carriedWeight: equipment.totalWeight,
              basicMove: derived.basicMove,
              dodge: derived.dodge
            });
            const loadNames = ["Без нагрузки", "Лёгкая", "Средняя", "Тяжёлая", "Очень тяжёлая"];
            const loadCard = el("article", "derived-stat");
            loadCard.append(
              el("span", "derived-stat-label", "Текущая нагрузка"),
              el("strong", "derived-stat-value", loadNames[load.level]),
              el("p", "campaign-status", `Перемещение: ${load.move} · Уклонение: ${load.dodge}${load.withinMaximum ? "" : " · превышен предел 10×BL"}`)
            );
            content.append(loadCard);
          } else {
            content.append(el("p", "campaign-status", `Нагрузка не рассчитана: у ${equipment.itemsWithoutWeight} переносимых предмет(ов) не указана масса. Заполните её в разделе «Снаряжение».`));
          }
        } catch {
          content.append(el("p", "notice-error", "Не удалось рассчитать нагрузку. Проверьте массу снаряжения."));
        }
        content.append(el("p", "campaign-status", "Масса указана в фунтах (lb). В нагрузку входят только предметы с отметкой «Персонаж несёт». Старые записи без отдельного признака считаются переносимыми для совместимости; неизвестная масса переносимого предмета блокирует итоговый расчёт."));
        const quickAccess = el("section", "feature-card character-quick-access");
        quickAccess.append(el("h3", "", "Быстрый доступ"));
        quickAccess.append(el("p", "campaign-status", "Здесь собраны закреплённые навыки и оружие. Управлять списком можно прямо в разделах «Навыки» и «Снаряжение»."));
        const createRoll = async (sourceType, sourceLabel, suggestedTarget = null) => {
          if (!canManage || !sessionApi) {
            notice(panel, "Самостоятельные броски навыков и атак с листа пока не подключены. Мастер может создать запрос из активной игровой сессии.", "info");
            return;
          }
          try {
            const sessions = await sessionApi.listCampaign(campaignId);
            const active = sessions.find(item => item.status === "active");
            if (!active) throw new Error("В кампании нет активной игровой сессии.");
            const rawTarget = globalThis.prompt(`Целевое число для «${sourceLabel}» (мастер задаёт его по листу и правилам):`, suggestedTarget === null ? "" : String(suggestedTarget));
            if (rawTarget === null) return;
            const baseTarget = Number(rawTarget);
            if (!Number.isInteger(baseTarget) || baseTarget < 1 || baseTarget > 100) {
              throw new Error("Целевое число должно быть целым от 1 до 100.");
            }
            const storageKey = `gurps-easy:roll-request:${active.id}:${character.id}:${sourceType}:${sourceLabel}:${baseTarget}:0:0`;
            const idempotencyKey = getOrCreatePersistentIdempotencyKey(storageKey);
            await sessionApi.createRollRequest(active.id, character.id, {
              sourceType, sourceLabel, baseTarget, publicModifier: 0, privateModifier: 0, idempotencyKey
            });
            try { globalThis.localStorage?.removeItem(storageKey); } catch {}
            notice(panel, `Запрос «${sourceLabel}» отправлен в активную игровую сессию.`, "success");
          } catch (error) {
            notice(panel, errorText(error), "error");
          }
        };
        const createSelfAttributeRoll = async key => {
          try {
            const sessions = await sessionApi.listCampaign(campaignId);
            const active = sessions.find(item => item.status === "active");
            if (!active) throw new Error("В кампании нет активной игровой сессии.");
            const storageKey = `gurps-easy:self-attribute-roll:${active.id}:${character.id}:${key}:0`;
            const idempotencyKey = getOrCreatePersistentIdempotencyKey(storageKey);
            await sessionApi.createSelfAttributeRoll(active.id, character.id, key, 0, idempotencyKey);
            try { globalThis.localStorage?.removeItem(storageKey); } catch {}
            notice(panel, `Запрос проверки ${key.toUpperCase()} отправлен в активную игровую сессию.`, "success");
          } catch (error) {
            notice(panel, errorText(error), "error");
          }
        };
        const appendPinnedGroup = (label, key, entries) => {
          const group = el("div", "character-quick-access-group");
          group.append(el("h4", "", label));
          const pinned = entries.filter(entry => draft.combat.quick_access[key].includes(entry.id));
          if (!pinned.length) group.append(el("p", "empty-state", "Пока ничего не закреплено. Добавьте запись из соответствующего раздела."));
          for (const entry of pinned) {
            const row = el("article", "character-quick-access-item");
            row.append(el("strong", "", entry.name));
            if (entry.notes) row.append(el("p", "campaign-status", entry.notes));
            if (key === "weapons" && entry.carried === false) {
              row.append(el("p", "campaign-status", "На хранении · оружие недоступно"));
            } else {
              const action = el("button", "button button-secondary", key === "weapons" ? "Запросить атаку" : "Запросить проверку");
              action.type = "button";
              if (canManage && sessionApi) {
                action.addEventListener("click", () => createRoll(key === "weapons" ? "attack" : "skill", entry.name));
                row.append(action);
              } else {
                row.append(el("span", "campaign-status", "Запрос броска создаёт мастер в игровой сессии."));
              }
            }
            if (canEdit) {
              const unpin = el("button", "button button-secondary", "Убрать");
              unpin.type = "button";
              unpin.addEventListener("click", () => {
                draft.combat.quick_access[key] = draft.combat.quick_access[key].filter(id => id !== entry.id);
                markDirty();
                renderTab();
              });
              row.append(unpin);
            }
            group.append(row);
          }
          quickAccess.append(group);
        };
        if (canEdit || visibleSections.attributes) {
          const attributeGroup = el("div", "character-quick-access-group");
          attributeGroup.append(el("h4", "", "Характеристики"));
          const attributeLabels = { st: "СИЛ (ST)", dx: "ЛОВ (DX)", iq: "ИНТ (IQ)", ht: "ЗДР (HT)" };
          const pinnedAttributes = draft.combat.quick_access.attributes.filter(key => Object.hasOwn(attributeLabels, key));
          if (!pinnedAttributes.length) attributeGroup.append(el("p", "empty-state", "Характеристики не закреплены."));
          for (const key of pinnedAttributes) {
            const row = el("article", "character-quick-access-item");
            row.append(el("strong", "", `${attributeLabels[key]} · ${draft.attributes[key]}`));
            if (character.owner_id === user.id && !canManage && sessionApi) {
              const action = el("button", "button button-secondary", "Проверка");
              action.type = "button";
              action.addEventListener("click", () => createSelfAttributeRoll(key));
              row.append(action);
            } else if (canManage && sessionApi) {
              const action = el("button", "button button-secondary", "Запросить проверку");
              action.type = "button";
              action.addEventListener("click", () => createRoll("attribute", attributeLabels[key], draft.attributes[key]));
              row.append(action);
            } else {
              row.append(el("span", "campaign-status", "Самостоятельная проверка недоступна."));
            }
            if (canEdit) {
              const unpin = el("button", "button button-secondary", "Убрать");
              unpin.type = "button";
              unpin.addEventListener("click", () => {
                draft.combat.quick_access.attributes = draft.combat.quick_access.attributes.filter(id => id !== key);
                markDirty();
                renderTab();
              });
              row.append(unpin);
            }
            attributeGroup.append(row);
          }
          quickAccess.append(attributeGroup);
        } else {
          quickAccess.append(el("p", "campaign-status", "Характеристики скрыты владельцем персонажа."));
        }
        appendPinnedGroup("Навыки", "skills", draft.skills);
        appendPinnedGroup("Оружие", "weapons", draft.equipment.filter(item => item.kind === "weapon"));
        const defenseActions = el("div", "character-combat-actions");
        defenseActions.append(el("h3", "", "Боевые действия"));
        defenseActions.append(el("p", "campaign-status", "Мастер может создать запрос на бросок. Целевое число парирования, блока и уклонения пока задаётся мастером вручную, поскольку полная автоматизация этих расчётов ещё не реализована."));
        if (canManage && sessionApi) {
          for (const [label, targetName] of [["Атака", "attack"], ["Парирование", "skill"], ["Уклонение", "skill"], ["Блок", "skill"]]) {
            const action = el("button", "button button-secondary", label);
            action.type = "button";
            action.addEventListener("click", () => createRoll(targetName, label));
            defenseActions.append(action);
          }
        } else {
          defenseActions.append(el("p", "campaign-status", "Ожидает запроса мастера из активной игровой сессии."));
        }
        quickAccess.append(defenseActions);
        content.append(quickAccess);
      } else if (activeTab === "notes") {
        makeInput(content, "Заметки игрока", "notes", draft.notes, { rows: 12, maxLength: 10000 });
        content.lastChild.querySelector("textarea").dataset.draftPath = "notes";
      }
      if (!canEdit || (creating && pendingCreation)) {
        for (const control of content.querySelectorAll("input, textarea")) control.readOnly = true;
        for (const control of content.querySelectorAll("select, button")) control.disabled = true;
        if (creating && pendingCreation) {
          content.prepend(el("p", "notice-info", "Восстанавливается ранее начатое создание. Исходные данные заблокированы, чтобы повторный запрос точно использовал тот же payload и ключ. Нажмите «Повторить создание», чтобы завершить операцию."));
        }
      }
    };
    if (migrationRequired && canEdit) {
      dirty = true;
      notice(panel, "Формат старой карточки обновлён в памяти. Нажмите «Сохранить», чтобы закрепить обновление. До этого исходная запись в базе не меняется.", "info");
    }
    const markDirty = () => { dirty = true; status.textContent = "Есть несохранённые изменения"; };
    const onBeforeUnload = event => {
      if (!dirty) return;
      event.preventDefault();
      event.returnValue = "";
    };
    const onEditorNavigation = event => {
      const anchor = event.target.closest?.('a[href^="#"]');
      if (!anchor) return;
      if (!dirty) {
        globalThis.removeEventListener("beforeunload", onBeforeUnload);
        return;
      }
      if (!globalThis.confirm("Есть несохранённые изменения. Покинуть лист без сохранения?")) {
        event.preventDefault();
        event.stopPropagation();
      } else {
        dirty = false;
        globalThis.removeEventListener("beforeunload", onBeforeUnload);
      }
    };
    panel.addEventListener("input", markDirty);
    panel.addEventListener("click", onEditorNavigation, true);
    globalThis.addEventListener("beforeunload", onBeforeUnload);
    if (!canEdit && !creating) {
      const refreshVisibility = async () => {
        try {
          const latest = await characterApi.get(character.id);
          if (!latest?.visible_sections) return;
          const changed = visibilityKeys.some(key =>
            (latest.visible_sections[key] !== false) !== visibleSections[key]
          );
          if (changed) {
            visibleSections = Object.fromEntries(visibilityKeys.map(key => [
              key, latest.visible_sections[key] !== false
            ]));
            renderTab();
          }
        } catch {
          // Временная ошибка обновления не должна ломать режим просмотра.
        }
      };
      const visibilityPoll = globalThis.setInterval(refreshVisibility, 3000);
      const stopVisibilityPoll = () => {
        globalThis.clearInterval(visibilityPoll);
        globalThis.removeEventListener("hashchange", stopVisibilityPoll);
      };
      globalThis.addEventListener("hashchange", stopVisibilityPoll, { once: true });
    }
    if (!canEdit) {
      status.textContent = "Режим просмотра · редактировать может владелец, мастер или владелец кампании";
    }
    if (canEdit) save.addEventListener("click", async () => {
      syncFields();
      if (!nameValue.trim()) {
        notice(panel, "Укажите имя персонажа.", "error");
        activeTab = "general"; renderTab(); return;
      }
      if (saving) return;
      saving = true; save.disabled = true; status.textContent = "Сохраняем…";
      try {
        if (creating) {
          const pendingKey = `gurps-easy:character-create:${user.id}:${campaignId}`;
          let pending = pendingCreation;
          if (!pending) {
            const idempotencyKey = globalThis.crypto?.randomUUID?.();
            if (!idempotencyKey) throw new Error("Не удалось создать ключ безопасного создания. Персонаж не отправлен.");
            pending = {
              idempotencyKey,
              payload: {
                campaignId, ownerId: user.id, name: nameValue.trim(),
                concept: String(conceptValue ?? "").trim(), data: structuredClone(draft)
              }
            };
            try {
              globalThis.localStorage.setItem(pendingKey, JSON.stringify(pending));
              if (globalThis.localStorage.getItem(pendingKey) !== JSON.stringify(pending)) {
                throw new Error("Не удалось проверить сохранение операции.");
              }
            } catch {
              throw new Error("Не удалось сохранить операцию создания в браузере. Персонаж не отправлен.");
            }
          }
          character = await characterApi.create({ ...pending.payload, idempotencyKey: pending.idempotencyKey });
          globalThis.localStorage.removeItem(pendingKey);
          pendingCreation = null;
          dirty = false;
          globalThis.removeEventListener("beforeunload", onBeforeUnload);
          getRouter().navigate(`/characters/${character.id}`);
        } else {
          character = await characterApi.update(character.id, {
            name: nameValue, concept: conceptValue, data: draft, expectedVersion: character.version
          });
          try {
            const derived = calculateSecondaryCharacteristics(character.data.attributes, character.data.secondary_adjustments || {});
            for (const [key, maximum] of [["hp", derived.hp], ["fp", derived.fp]]) {
              const label = panel.querySelector(`[data-current-maximum="${key}"]`);
              if (label) label.textContent = `${key.toUpperCase()} · максимум ${maximum}`;
            }
          } catch { /* Invalid drafts are rejected by the character API before this point. */ }
          dirty = false;
          status.textContent = `Сохранено · версия ${character.version}`;
          notice(panel, "Персонаж сохранён.", "success");
        }
      } catch (error) {
        if (error.code === "CHARACTER_VERSION_CONFLICT") {
          status.textContent = "Конфликт сохранения";
          notice(panel, "Этот персонаж изменили в другом окне. Ваши данные сохранены в редакторе; обновите страницу и сравните изменения перед повторным сохранением.", "error");
        } else {
          status.textContent = "Не удалось сохранить";
          notice(panel, errorText(error), "error");
        }
      } finally {
        saving = false; save.disabled = false;
      }
    });
    renderTab();
  };


}
