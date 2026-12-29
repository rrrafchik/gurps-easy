import { button, card, el, errorText, field, link, notice } from "../core/dom.mjs";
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
    try {
      const campaign = await campaignApi.get(id);
      if (!campaign) {
        panel.lastChild.textContent = "Кампания не найдена или у вас нет доступа.";
        return;
      }
      panel.querySelector("h1").textContent = campaign.title;
      panel.querySelector(".lead").textContent = campaign.summary || campaign.description || "Игровое пространство GURPS Easy.";
      const roomNavigation = createCampaignRoomNavigation(id, "overview");
      panel.append(roomNavigation);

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
                    const detail = skillDetail || (statLabel && eventData.previous_value !== undefined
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
                const statLabel = isSkill ? payload.skill_name || "Навык" : ({
                  st: "СИЛ (ST)", dx: "ЛОВ (DX)", iq: "ИНТ (IQ)", ht: "ЗДР (HT)",
                  hp: "HP", fp: "FP", will: "Воля", per: "Восприятие",
                  basicSpeed: "Базовая скорость", basicMove: "Перемещение"
                })[payload.attribute || payload.key] || payload.attribute || payload.key || "Характеристика";
                const isDecrease = payload.direction === -1 || notification.type === "character_progression_changed" && payload.cost === 0;
                const change = isSkill
                  ? `${payload.previous_level ?? "—"} → ${payload.new_level ?? "не изучен"}`
                  : `${payload.previous_value ?? "?"} → ${payload.new_value ?? "?"}`;
                const cost = Number(payload.cost || 0);
                const row = el("article", "campaign-notification-row");
                row.append(
                  el("strong", "", `${payload.character_name || "Персонаж"} · ${statLabel}`),
                  el("span", "campaign-status", `${isDecrease ? "Понижение" : "Повышение"}: ${change} · ${cost ? `списано ${cost} CP` : "CP не возвращаются"}`),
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
    } catch (error) { panel.lastChild.textContent = errorText(error); }
  };
}
