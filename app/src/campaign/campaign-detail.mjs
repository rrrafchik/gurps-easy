import { button, card, el, errorText, field, link, notice, selectField } from "../core/dom.mjs";
import { createCampaignRoomNavigation } from "./campaign-room-nav.mjs";
import { createSessionRollPanel } from "./session-roll-panel.mjs";

export function createCampaignDetailRenderer({ root, getRouter, campaignApi, sessionApi, characterApi }) {
  let campaignNotificationPoll = null;
  return async function renderCampaignDetail(id) {
    if (campaignNotificationPoll !== null) {
      globalThis.clearInterval(campaignNotificationPoll);
      campaignNotificationPoll = null;
    }
    const panel = card("Кампания", "Загружаем данные…");
    root.replaceChildren(panel);
    let loadStage = "получение кампании";
    try {
      const campaign = await campaignApi.get(id);
      if (!campaign) {
        panel.lastChild.textContent = "Кампания не найдена или у вас нет доступа.";
        return;
      }
      loadStage = "отрисовка заголовка кампании";
      panel.querySelector("h1").textContent = campaign.title;
      panel.querySelector(".lead").textContent = campaign.summary || campaign.description || "Игровое пространство GURPS Easy.";
      const roomNavigation = createCampaignRoomNavigation(id, "overview");
      panel.append(roomNavigation);

      loadStage = "проверка прав доступа";
      let canEdit = false;
      let canArchive = false;
      let canViewInvitations = false;
      let canManageSessions = false;
      try {
        [canEdit, canArchive, canViewInvitations, canManageSessions] = await Promise.all([
          campaignApi.hasPermission(id, "campaign.edit"),
          campaignApi.hasPermission(id, "campaign.archive"),
          campaignApi.hasPermission(id, "invitation.view"),
          campaignApi.hasPermission(id, "character.manage")
        ]);
        if (canViewInvitations) roomNavigation.append(link(`/campaigns/${id}/invitations`, "Приглашения", "campaign-room-nav-link"));
      } catch (error) {
        notice(panel, `Не удалось загрузить дополнительные действия кампании. Основная навигация доступна. ${errorText(error)}`, "error");
      }
      loadStage = "подготовка каталога черт";
      if (canManageSessions && campaignApi.listTraitCatalog) {
        const catalogPanel = el("section", "feature-card campaign-trait-catalog");
        catalogPanel.append(
          el("h2", "", "Каталог преимуществ и недостатков"),
          el("p", "lead", "Мастер задаёт стоимость черты один раз. Игроки покупают преимущества и снимают недостатки самостоятельно; одобрение не требуется. Поддерживаются фиксированная и уровневая стоимость, допустимые enhancements/limitations, prerequisites и несовместимости, заданные мастером для кампании.")
        );
        const catalogStatus = el("p", "campaign-status", "");
        const catalogList = el("div", "campaign-list");
        const form = el("form", "auth-form campaign-trait-catalog-form");
        const traitName = field(form, "traitName", "Название черты", { maxLength: 120 });
        const traitType = selectField(form, "traitType", "Тип", [
          ["advantage", "Преимущество"], ["disadvantage", "Недостаток"]
        ]);
        const costMode = selectField(form, "traitCostMode", "Стоимость", [
          ["fixed", "Фиксированная"], ["per_level", "За уровень"]
        ]);
        const baseCost = field(form, "traitBaseCost", "Стоимость (CP)", { type: "number", value: "1" });
        baseCost.min = "1"; baseCost.max = "1000"; baseCost.step = "1";
        const maxLevel = field(form, "traitMaxLevel", "Максимальный уровень", { type: "number", value: "1" });
        maxLevel.min = "1"; maxLevel.max = "100"; maxLevel.step = "1";
        const source = field(form, "traitSource", "Источник", { value: "campaign custom", maxLength: 300 });
        const description = field(form, "traitDescription", "Описание / заметки", { required: false, maxLength: 2000, rows: 3 });
        const modifierBuilder = el("section", "campaign-trait-modifier-builder");
        modifierBuilder.append(el("strong", "", "Допустимые модификаторы преимущества"));
        modifierBuilder.append(el("p", "campaign-status", "Мастер задаёт проценты один раз. Игрок сможет выбрать только эти варианты; сумма limitations не может быть ниже −80%."));
        const modifierRows = el("div", "campaign-trait-modifier-rows");
        const modifierDefinitions = [];
        let editingTraitId = null;
        const addModifier = button("Добавить модификатор", "button button-secondary");
        addModifier.type = "button";
        const addModifierRow = (initial = {}) => {
          const row = el("div", "campaign-trait-modifier-row");
          const modifierName = field(row, "modifierName", "Название", { maxLength: 100, value: initial.name || "" });
          const modifierKind = selectField(row, "modifierKind", "Тип", [
            ["enhancement", "Усиление (+%)"], ["limitation", "Ограничение (−%)"]
          ]);
          modifierKind.value = initial.kind || "enhancement";
          const modifierPercent = field(row, "modifierPercent", "Процент", { type: "number", value: String(Math.abs(Number(initial.percent) || 10)) });
          modifierPercent.min = "1"; modifierPercent.max = modifierKind.value === "limitation" ? "80" : "1000"; modifierPercent.step = "1";
          const modifierSource = field(row, "modifierSource", "Источник", { required: false, maxLength: 300, value: initial.source || "" });
          const remove = button("Убрать", "button button-secondary");
          remove.type = "button";
          const item = { id: initial.id || null, row, modifierName, modifierKind, modifierPercent, modifierSource };
          remove.addEventListener("click", () => {
            const index = modifierDefinitions.indexOf(item);
            if (index >= 0) modifierDefinitions.splice(index, 1);
            row.remove();
          });
          modifierKind.addEventListener("change", () => {
            const limitation = modifierKind.value === "limitation";
            modifierPercent.min = limitation ? "1" : "1";
            modifierPercent.max = limitation ? "80" : "1000";
            modifierPercent.value = String(Math.abs(Number(modifierPercent.value) || 10));
          });
          row.append(remove);
          modifierRows.append(row);
          modifierDefinitions.push(item);
        };
        addModifier.addEventListener("click", () => addModifierRow());
        modifierBuilder.append(modifierRows, addModifier);
        traitType.addEventListener("change", () => {
          modifierBuilder.hidden = traitType.value !== "advantage";
        });
        modifierBuilder.hidden = traitType.value !== "advantage";

        const restrictionBuilder = el("section", "campaign-trait-restriction-builder");
        restrictionBuilder.append(
          el("strong", "", "Требования и несовместимости"),
          el("p", "campaign-status", "Это ограничения кампании, заданные мастером. Они не считаются универсальными правилами GURPS.")
        );
        const prerequisiteRows = [];
        const incompatibleRows = [];
        let traitCatalog = [];
        const renderTraitRestrictions = (initial = {}) => {
          restrictionBuilder.replaceChildren(
            el("strong", "", "Требования и несовместимости"),
            el("p", "campaign-status", "Это ограничения кампании, заданные мастером. Они не считаются универсальными правилами GURPS.")
          );
          prerequisiteRows.splice(0);
          incompatibleRows.splice(0);
          const initialPrerequisites = new Map((initial.prerequisites || []).map(item => [item.trait_id, item.min_level]));
          const initialIncompatible = new Set(initial.incompatible_trait_ids || []);
          const available = traitCatalog.filter(item => item.id !== editingTraitId);
          const prerequisiteGroup = el("div", "campaign-trait-restriction-group");
          prerequisiteGroup.append(el("strong", "", "Требуемые черты"));
          if (!available.length) prerequisiteGroup.append(el("p", "campaign-status", "Добавьте другие черты в каталог, чтобы задавать требования."));
          for (const entry of available) {
            const row = el("div", "campaign-trait-restriction-row");
            const label = el("label", "campaign-trait-restriction-choice");
            const checkbox = el("input");
            checkbox.type = "checkbox";
            checkbox.checked = initialPrerequisites.has(entry.id);
            const name = el("span", "", entry.name);
            if (entry.archived_at) name.append(el("small", "campaign-status", " · архивирована"));
            label.append(checkbox, name);
            const minLevel = field(row, "requiredTraitLevel", "Минимальный уровень", {
              type: "number", value: String(initialPrerequisites.get(entry.id) || 1)
            });
            minLevel.min = "1"; minLevel.max = "100"; minLevel.step = "1";
            minLevel.disabled = !checkbox.checked;
            checkbox.addEventListener("change", () => { minLevel.disabled = !checkbox.checked; });
            row.prepend(label);
            prerequisiteGroup.append(row);
            prerequisiteRows.push({ id: entry.id, checkbox, minLevel });
          }
          const incompatibleGroup = el("div", "campaign-trait-restriction-group");
          incompatibleGroup.append(el("strong", "", "Несовместимые черты"));
          for (const entry of available) {
            const label = el("label", "campaign-trait-restriction-choice");
            const checkbox = el("input");
            checkbox.type = "checkbox";
            checkbox.checked = initialIncompatible.has(entry.id);
            const name = el("span", "", entry.name);
            if (entry.archived_at) name.append(el("small", "campaign-status", " · архивирована"));
            label.append(checkbox, name);
            incompatibleGroup.append(label);
            incompatibleRows.push({ id: entry.id, checkbox });
          }
          restrictionBuilder.append(prerequisiteGroup, incompatibleGroup);
        };
        renderTraitRestrictions();
        const save = button("Добавить в каталог", "button button-primary");
        save.type = "submit";
        const refreshCatalog = async () => {
          catalogList.replaceChildren(el("p", "loading-state", "Загружаем каталог…"));
          try {
            const entries = await campaignApi.listTraitCatalog(id);
            traitCatalog = entries;
            catalogList.replaceChildren();
            if (!entries.length) catalogList.append(el("p", "empty-state", "Каталог пока пуст."));
            for (const entry of entries) {
              const row = el("article", "campaign-card");
              const typeLabel = entry.trait_type === "advantage" ? "Преимущество" : "Недостаток";
              const costLabel = entry.cost_mode === "fixed"
                ? `${entry.base_cost} CP`
                : `${entry.base_cost} CP за уровень · максимум ${entry.max_level}`;
              row.append(
                el("h3", "", entry.name),
                el("span", "campaign-status", `${typeLabel} · ${costLabel}`),
                el("p", "", entry.description || "Без описания"),
                el("small", "campaign-status", entry.source || "Источник не указан")
              );
              if (Array.isArray(entry.allowed_modifiers) && entry.allowed_modifiers.length) {
                row.append(el("p", "campaign-status",
                  `Модификаторы: ${entry.allowed_modifiers.map(item => `${item.name} (${item.percent > 0 ? "+" : ""}${item.percent}%)`).join(", ")}`));
              }
              if (Array.isArray(entry.prerequisites) && entry.prerequisites.length) {
                row.append(el("p", "campaign-status",
                  `Требования: ${entry.prerequisites.map(item => {
                    const required = entries.find(candidate => candidate.id === item.trait_id);
                    return `${required?.name || "Черта"} · уровень ${item.min_level}`;
                  }).join(", ")}`));
              }
              if (Array.isArray(entry.incompatible_trait_ids) && entry.incompatible_trait_ids.length) {
                row.append(el("p", "campaign-status",
                  `Несовместима с: ${entry.incompatible_trait_ids.map(id => entries.find(candidate => candidate.id === id)?.name || "Черта").join(", ")}`));
              }
              if (entry.archived_at) row.append(el("span", "campaign-status", "Архивирована"));
              else {
                const edit = button("Изменить", "button button-secondary");
                edit.type = "button";
                edit.addEventListener("click", () => {
                  editingTraitId = entry.id;
                  traitName.value = entry.name;
                  traitType.value = entry.trait_type;
                  costMode.value = entry.cost_mode;
                  baseCost.value = String(entry.base_cost);
                  maxLevel.value = String(entry.max_level);
                  maxLevel.disabled = entry.cost_mode === "fixed";
                  source.value = entry.source || "campaign custom";
                  description.value = entry.description || "";
                  modifierDefinitions.splice(0);
                  modifierRows.replaceChildren();
                  for (const modifier of (entry.allowed_modifiers || [])) addModifierRow(modifier);
                  modifierBuilder.hidden = entry.trait_type !== "advantage";
                  renderTraitRestrictions(entry);
                  save.textContent = "Сохранить изменения";
                  form.scrollIntoView?.({ behavior: "smooth", block: "start" });
                });
                row.append(edit);
                const archive = button("Убрать из каталога", "button button-secondary");
                archive.type = "button";
                archive.addEventListener("click", async () => {
                  archive.disabled = true;
                  try {
                    await campaignApi.archiveTraitCatalogEntry(id, entry.id);
                    await refreshCatalog();
                  } catch (error) {
                    catalogStatus.textContent = errorText(error);
                    archive.disabled = false;
                  }
                });
                row.append(archive);
              }
              catalogList.append(row);
            }
          } catch (error) {
            catalogList.replaceChildren(el("p", "notice-error", errorText(error)));
          }
        };
        costMode.addEventListener("change", () => {
          maxLevel.disabled = costMode.value === "fixed";
          if (costMode.value === "fixed") maxLevel.value = "1";
        });
        form.addEventListener("submit", async event => {
          event.preventDefault();
          const price = Number(baseCost.value);
          const levels = Number(maxLevel.value);
          if (!Number.isInteger(price) || price < 1 || price > 1000) {
            baseCost.setCustomValidity("Стоимость должна быть целым числом от 1 до 1000 CP.");
            baseCost.reportValidity();
            return;
          }
          baseCost.setCustomValidity("");
          if (!Number.isInteger(levels) || levels < 1 || levels > 100) {
            maxLevel.setCustomValidity("Максимальный уровень должен быть от 1 до 100.");
            maxLevel.reportValidity();
            return;
          }
          maxLevel.setCustomValidity("");
          save.disabled = true;
          const wasEditing = Boolean(editingTraitId);
          try {
            await campaignApi.saveTraitCatalogEntry(id, {
              id: editingTraitId,
              traitType: traitType.value, name: traitName.value,
              description: description.value, costMode: costMode.value,
              baseCost: price, maxLevel: costMode.value === "fixed" ? 1 : levels,
              source: source.value,
              allowedModifiers: traitType.value === "advantage" ? modifierDefinitions.map(item => {
                const percent = Number(item.modifierPercent.value);
                const kind = item.modifierKind.value;
                if (!item.modifierName.value.trim() || !Number.isInteger(percent) || percent < 1
                  || percent > (kind === "limitation" ? 80 : 1000)) {
                  throw new Error("Заполните название и корректный процент каждого модификатора.");
                }
                const modifierId = item.id || globalThis.crypto?.randomUUID?.();
                if (!modifierId) throw new Error("Браузер не поддерживает безопасные идентификаторы модификаторов.");
                return { id: modifierId, name: item.modifierName.value.trim(), kind,
                  percent: kind === "limitation" ? -percent : percent,
                  source: item.modifierSource.value.trim() };
              }) : [],
              prerequisites: prerequisiteRows.filter(item => item.checkbox.checked).map(item => ({
                traitId: item.id, minLevel: Number(item.minLevel.value)
              })),
              incompatibleTraitIds: incompatibleRows.filter(item => item.checkbox.checked).map(item => item.id)
            });
            form.reset();
            editingTraitId = null;
            save.textContent = "Добавить в каталог";
            modifierDefinitions.splice(0);
            modifierRows.replaceChildren();
            modifierBuilder.hidden = traitType.value !== "advantage";
            renderTraitRestrictions();
            maxLevel.value = "1";
            baseCost.value = "1";
            source.value = "campaign custom";
            catalogStatus.textContent = wasEditing ? "Изменения каталога сохранены." : "Черта добавлена. Игроки уже могут её использовать.";
            await refreshCatalog();
          } catch (error) {
            catalogStatus.textContent = errorText(error);
          } finally {
            save.disabled = false;
          }
        });
        form.append(modifierBuilder, restrictionBuilder, save);
        catalogPanel.append(form, catalogStatus, catalogList);
        panel.append(catalogPanel);
        await refreshCatalog();
      }
      loadStage = "загрузка игровой комнаты и сессий";
      if (sessionApi) {
        const room = el("section", "feature-card campaign-room");
        room.append(el("h2", "", "Игровая комната"));
        room.append(el("p", "lead", "Одна общая комната кампании. Игровые сессии находятся внутри неё."));
        const sessionList = el("div", "campaign-list");
        sessionList.append(el("p", "loading-state", "Загружаем игровые сессии…"));
        room.append(sessionList);
        const refreshSessions = async () => {
          sessionList.replaceChildren(el("p", "loading-state", "Обновляем список…"));
          try {
            const sessions = await sessionApi.listCampaign(id);
            sessionList.replaceChildren();
            if (!sessions.length) sessionList.append(el("p", "lead", "Сессий пока нет."));
            for (const gameSession of sessions) {
              const row = el("article", "campaign-card room-session");
              const statusLabel = ({ planned: "Запланирована", active: "Идёт", ended: "Завершена" })[gameSession.status] || gameSession.status;
              row.append(el("h3", "", gameSession.title), el("span", "campaign-status", statusLabel));
              if (gameSession.status === "active") row.append(el("p", "lead", "Текущая активная сессия кампании."));
              const journal = el("details", "room-session-journal");
              const journalSummary = el("summary", "", "Журнал сессии");
              const journalList = el("div", "room-session-journal-list");
              journal.append(journalSummary, journalList);
              journalSummary.addEventListener("click", async () => {
                if (journal.dataset.loaded === "true" || journal.dataset.loading === "true") return;
                journal.dataset.loading = "true";
                journalList.replaceChildren(el("p", "loading-state", "Загружаем журнал…"));
                try {
                  const events = await sessionApi.listEvents(gameSession.id);
                  journalList.replaceChildren();
                  if (!events.length) journalList.append(el("p", "lead", "Событий пока нет."));
                  for (const event of events) {
                    const entry = el("article", "room-journal-entry");
                    const date = event.created_at ? new Date(event.created_at).toLocaleString("ru-RU") : "Время неизвестно";
                    const eventLabels = {
                      attribute_purchased: "Повышена основная характеристика",
                      attribute_decreased: "Понижена основная характеристика",
                      secondary_adjusted: "Изменена вторичная характеристика",
                      skill_adjusted: "Изменён уровень навыка"
                    };
                    const eventData = event.event_data || {};
                    const statLabel = ({
                      st: "ST", dx: "DX", iq: "IQ", ht: "HT", hp: "HP", fp: "FP",
                      will: "Воля", per: "Восприятие", basicSpeed: "Базовая скорость", basicMove: "Перемещение"
                    })[eventData.attribute || eventData.key] || eventData.attribute || eventData.key || "";
                    const skillDetail = event.event_type === "skill_adjusted"
                      ? `${eventData.skill_name || "Навык"}: ${eventData.previous_level ?? "—"} → ${eventData.new_level ?? "не изучен"} · стоимость уровня ${eventData.new_points} CP${eventData.cost ? ` · −${eventData.cost} CP` : " · без возврата CP"}`
                      : "";
                    const traitDetail = event.event_type === "trait_adjusted"
                      ? `${eventData.trait_name || "Черта"}: уровень ${eventData.previous_level} → ${eventData.new_level}${eventData.cost ? ` · −${eventData.cost} CP` : eventData.trait_type === "disadvantage" && eventData.direction === 1 ? " · без начисления CP" : " · без возврата CP"}${eventData.modifiers?.length ? ` · модификаторы: ${eventData.modifiers.map(item => `${item.name} (${item.percent > 0 ? "+" : ""}${item.percent}%)`).join(", ")}` : ""}`
                      : "";
                    const detail = traitDetail || skillDetail || (statLabel && eventData.previous_value !== undefined
                      ? `${statLabel}: ${eventData.previous_value} → ${eventData.new_value}${eventData.cost ? ` · −${eventData.cost} CP` : eventData.direction === -1 || event.event_type === "attribute_decreased" ? " · без возврата CP" : ""}`
                      : "");
                    entry.append(el("strong", "", eventLabels[event.event_type] || event.event_type), el("time", "", date));
                    if (detail) entry.append(el("span", "campaign-status", detail));
                    journalList.append(entry);
                  }
                  journal.dataset.loaded = "true";
                } catch (error) {
                  journalList.replaceChildren(el("p", "notice-error", errorText(error)));
                } finally { journal.dataset.loading = "false"; }
              });
              row.append(journal);
              if (canManageSessions && gameSession.status === "planned") {
                const start = el("button", "button button-primary", "Начать сессию");
                start.type = "button";
                start.addEventListener("click", async () => {
                  start.disabled = true;
                  try { await sessionApi.transition(gameSession.id, "start"); await refreshSessions(); }
                  catch (error) { notice(room, errorText(error), "error"); start.disabled = false; }
                });
                row.append(start);
              }
              if (canManageSessions && gameSession.status === "active") {
                const end = el("button", "button button-secondary", "Завершить сессию");
                end.type = "button";
                end.addEventListener("click", async () => {
                  if (!globalThis.confirm("Завершить игровую сессию?")) return;
                  end.disabled = true;
                  try { await sessionApi.transition(gameSession.id, "end"); await refreshSessions(); }
                  catch (error) { notice(room, errorText(error), "error"); end.disabled = false; }
                });
                row.append(end);
              }
              sessionList.append(row);
              if (gameSession.status === "active") {
                row.append(createSessionRollPanel({ campaignId: id, sessionId: gameSession.id, sessionApi, characterApi, canManage: canManageSessions }));
              }
            }
          } catch (error) {
            sessionList.replaceChildren(el("p", "notice-error", errorText(error)));
          }
        };
        await refreshSessions();
        if (canManageSessions && characterApi?.listCampaignNotifications) {
          const notificationPanel = el("section", "feature-card campaign-notifications");
          notificationPanel.append(el("h2", "", "Уведомления об изменениях персонажей"));
          const notificationStatus = el("p", "campaign-status", "Загружаем уведомления…");
          const notificationList = el("div", "campaign-notification-list");
          const notificationRefresh = button("Обновить", "button button-secondary");
          notificationRefresh.type = "button";
          notificationPanel.append(notificationStatus, notificationRefresh, notificationList);
          room.append(notificationPanel);
          let notificationLoading = false;
          const refreshNotifications = async () => {
            if (notificationLoading) return;
            notificationLoading = true;
            notificationRefresh.disabled = true;
            try {
              const notifications = await characterApi.listCampaignNotifications(id);
              notificationList.replaceChildren();
              const unread = notifications.filter(item => !item.read_at).length;
              notificationStatus.textContent = unread ? `Непрочитанных уведомлений: ${unread}` : "Новых уведомлений нет.";
              for (const notification of notifications) {
                const payload = notification.payload || {};
                const isSkill = payload.kind === "skill";
                const isTrait = payload.kind === "trait";
                const statLabel = isTrait ? payload.trait_name || "Черта" : isSkill ? payload.skill_name || "Навык" : ({
                  st: "СИЛ (ST)", dx: "ЛОВ (DX)", iq: "ИНТ (IQ)", ht: "ЗДР (HT)",
                  hp: "HP", fp: "FP", will: "Воля", per: "Восприятие",
                  basicSpeed: "Базовая скорость", basicMove: "Перемещение"
                })[payload.attribute || payload.key] || payload.attribute || payload.key || "Характеристика";
                const isDecrease = payload.direction === -1 || (!isTrait && notification.type === "character_progression_changed" && payload.cost === 0);
                const change = isSkill || isTrait
                  ? `${payload.previous_level ?? "—"} → ${payload.new_level ?? "не изучен"}`
                  : `${payload.previous_value ?? "?"} → ${payload.new_value ?? "?"}`;
                const cost = Number(payload.cost || 0);
                const row = el("article", "campaign-notification-row");
                const actionLabel = isTrait
                  ? payload.trait_type === "disadvantage"
                    ? (isDecrease ? "Снятие недостатка" : "Добавление недостатка")
                    : (isDecrease ? "Понижение преимущества" : "Покупка преимущества")
                  : isDecrease ? "Понижение" : "Повышение";
                const costLabel = cost
                  ? `списано ${cost} CP`
                  : isTrait && payload.trait_type === "disadvantage" && payload.direction === 1
                    ? "без начисления CP"
                    : "без возврата CP";
                const modifierDetail = isTrait && Array.isArray(payload.modifiers) && payload.modifiers.length
                  ? ` · модификаторы: ${payload.modifiers.map(item => `${item.name} (${item.percent > 0 ? "+" : ""}${item.percent}%)`).join(", ")}`
                  : "";
                row.append(
                  el("strong", "", `${payload.character_name || "Персонаж"} · ${statLabel}`),
                  el("span", "campaign-status", `${actionLabel}: ${change} · ${costLabel}${modifierDetail}`),
                  el("time", "", notification.created_at ? new Date(notification.created_at).toLocaleString("ru-RU") : "")
                );
                if (!notification.read_at) {
                  const markRead = button("Отметить прочитанным", "button button-secondary");
                  markRead.type = "button";
                  markRead.addEventListener("click", async () => {
                    markRead.disabled = true;
                    try {
                      await characterApi.markCampaignNotificationRead(notification.id);
                      await refreshNotifications();
                    } catch (error) {
                      notificationStatus.textContent = errorText(error);
                      markRead.disabled = false;
                    }
                  });
                  row.append(markRead);
                }
                notificationList.append(row);
              }
            } catch (error) {
              notificationList.replaceChildren();
              notificationStatus.textContent = errorText(error);
            } finally {
              notificationLoading = false;
              notificationRefresh.disabled = false;
            }
          };
          notificationRefresh.addEventListener("click", refreshNotifications);
          await refreshNotifications();
          const pollId = globalThis.setInterval(() => {
            if (campaignNotificationPoll !== pollId) return;
            const currentPath = (globalThis.location?.hash || "").replace(/^#/, "").split("?")[0];
            if (currentPath !== `/campaigns/${encodeURIComponent(id)}`) {
              globalThis.clearInterval(pollId);
              campaignNotificationPoll = null;
              return;
            }
            if (globalThis.document?.visibilityState !== "hidden") refreshNotifications();
          }, 30000);
          campaignNotificationPoll = pollId;
        }
        if (canManageSessions) {
          const createForm = el("form", "auth-form");
          const titleInput = field(createForm, "session-title", "Новая игровая сессия", { maxLength: 160 });
          const create = button("Запланировать сессию");
          createForm.append(create);
          createForm.addEventListener("submit", async event => {
            event.preventDefault();
            create.disabled = true;
            try {
              await sessionApi.create(id, titleInput.value);
              titleInput.value = "";
              notice(room, "Сессия запланирована.", "success");
              await refreshSessions();
            } catch (error) { notice(room, errorText(error), "error"); }
            finally { create.disabled = false; }
          });
          room.append(createForm);
        }
        panel.append(room);
      }

      loadStage = "подготовка формы настроек кампании";
      if (canEdit) {
        const form = el("form", "auth-form");
        const title = field(form, "title", "Название", { value: campaign.title, maxLength: 120 });
        const summary = field(form, "summary", "Краткое описание", { value: campaign.summary || "", required: false, maxLength: 280 });
        const description = field(form, "description", "Описание", { value: campaign.description || "", required: false, maxLength: 10000, rows: 5 });
        const save = button("Сохранить изменения");
        form.append(save);
        panel.append(form);
        form.addEventListener("submit", async event => {
          event.preventDefault();
          save.disabled = true;
          try {
            await campaignApi.update(id, { title: title.value, summary: summary.value, description: description.value });
            notice(panel, "Кампания сохранена.", "success");
            panel.querySelector("h1").textContent = title.value.trim();
          } catch (error) { notice(panel, errorText(error), "error"); }
          finally { save.disabled = false; }
        });
      }
      loadStage = "подготовка управления архивированием";
      if (canArchive) {
        const archive = el("button", "button button-secondary", "Архивировать кампанию");
        archive.type = "button";
        panel.append(archive);
        archive.addEventListener("click", async () => {
          if (!globalThis.confirm("Архивировать кампанию? Она исчезнет из активного списка.")) return;
          archive.disabled = true;
          try { await campaignApi.archive(id); getRouter().navigate("/"); }
          catch (error) { notice(panel, errorText(error), "error"); archive.disabled = false; }
        });
      }
    } catch (error) {
      const detail = error instanceof Error ? (error.stack || error.message) : String(error);
      console.error("[GURPS Easy] Campaign detail failed", { campaignId: id, stage: loadStage, error });
      panel.lastChild.textContent = `Ошибка загрузки кампании (этап: ${loadStage}). ${errorText(error)} Подробности: ${detail}`;
    }
  };
}
