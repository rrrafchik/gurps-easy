import { button, card, el, errorText, field, link, notice } from "../core/dom.mjs";
import { createCampaignRoomNavigation } from "./campaign-room-nav.mjs";
import { createSessionRollPanel } from "./session-roll-panel.mjs";

export function createCampaignDetailRenderer({ root, getRouter, campaignApi, sessionApi, characterApi }) {
  let advancementInboxPoll = null;
  return async function renderCampaignDetail(id) {
    if (advancementInboxPoll !== null) {
      globalThis.clearInterval(advancementInboxPoll);
      advancementInboxPoll = null;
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
                    entry.append(el("strong", "", event.event_type), el("time", "", date));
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
        if (canManageSessions && characterApi?.listCampaignSecondaryAdvancementRequests) {
          const advancementInbox = el("section", "feature-card campaign-advancement-inbox");
          const inboxHeading = el("div", "campaign-advancement-inbox-heading");
          const inboxTitle = el("h2", "", "Заявки на развитие персонажей");
          const inboxRefresh = button("Обновить", "button button-secondary");
          inboxRefresh.type = "button";
          inboxHeading.append(inboxTitle, inboxRefresh);
          const inboxStatus = el("p", "campaign-status", "Загружаем заявки…");
          const inboxList = el("div", "campaign-advancement-inbox-list");
          advancementInbox.append(inboxHeading, inboxStatus, inboxList);
          room.append(advancementInbox);
          let inboxLoading = false;
          const refreshAdvancementInbox = async () => {
            if (inboxLoading) return;
            inboxLoading = true;
            inboxRefresh.disabled = true;
            inboxStatus.textContent = "Проверяем новые заявки…";
            try {
              const requests = await characterApi.listCampaignSecondaryAdvancementRequests(id);
              inboxList.replaceChildren();
              inboxStatus.textContent = requests.length
                ? `Ожидают решения: ${requests.length}`
                : "Новых заявок нет.";
              for (const request of requests) {
                const row = el("article", "campaign-advancement-request-row");
                const statLabel = ({ hp: "HP", fp: "FP", will: "Воля", per: "Восприятие", basicSpeed: "Базовая скорость", basicMove: "Перемещение" })[request.stat_key] || request.stat_key;
                const details = el("div", "campaign-advancement-request-details");
                details.append(
                  el("strong", "", request.character_name || "Персонаж"),
                  el("span", "", `${statLabel}: ${request.previous_value} → ${request.requested_value}`),
                  el("span", "campaign-status", `${request.cost} CP · доступно сейчас: ${request.available} CP`)
                );
                if (request.created_at) details.append(el("time", "", new Date(request.created_at).toLocaleString("ru-RU")));
                const actions = el("div", "home-actions");
                const approve = button("Одобрить", "button button-primary");
                const reject = button("Отклонить", "button button-secondary");
                approve.type = "button";
                reject.type = "button";
                const decide = async (approved, control) => {
                  approve.disabled = true;
                  reject.disabled = true;
                  control.textContent = approved ? "Одобряем…" : "Отклоняем…";
                  try {
                    await characterApi.reviewSecondaryAdvancement(request.id, approved);
                    inboxStatus.textContent = approved
                      ? `Заявка на ${statLabel} одобрена.`
                      : `Заявка на ${statLabel} отклонена.`;
                    await refreshAdvancementInbox();
                  } catch (error) {
                    inboxStatus.textContent = errorText(error);
                    approve.disabled = false;
                    reject.disabled = false;
                    control.textContent = approved ? "Одобрить" : "Отклонить";
                  }
                };
                approve.addEventListener("click", () => decide(true, approve));
                reject.addEventListener("click", () => decide(false, reject));
                actions.append(approve, reject);
                row.append(details, actions);
                inboxList.append(row);
              }
            } catch (error) {
              inboxList.replaceChildren();
              inboxStatus.textContent = errorText(error);
            } finally {
              inboxLoading = false;
              inboxRefresh.disabled = false;
            }
          };
          inboxRefresh.addEventListener("click", refreshAdvancementInbox);
          await refreshAdvancementInbox();
          if (characterApi.listCampaignNotifications) {
            const notificationPanel = el("section", "feature-card campaign-notifications");
            notificationPanel.append(el("h3", "", "Уведомления мастеру"));
            const notificationList = el("div", "campaign-notification-list");
            const notificationStatus = el("p", "campaign-status", "Загружаем уведомления…");
            notificationPanel.append(notificationStatus, notificationList);
            advancementInbox.append(notificationPanel);
            const refreshNotifications = async () => {
              try {
                const notifications = await characterApi.listCampaignNotifications(id);
                notificationList.replaceChildren();
                const unread = notifications.filter(item => !item.read_at).length;
                notificationStatus.textContent = unread ? `Непрочитанных: ${unread}` : "Новых уведомлений нет.";
                for (const notification of notifications) {
                  const payload = notification.payload || {};
                  const label = ({ st: "СИЛ (ST)", dx: "ЛОВ (DX)", iq: "ИНТ (IQ)", ht: "ЗДР (HT)" })[payload.attribute] || payload.attribute || "Характеристика";
                  const row = el("article", "campaign-notification-row");
                  row.append(
                    el("strong", "", `${payload.character_name || "Персонаж"} · ${label}`),
                    el("span", "campaign-status", `${payload.previous_value} → ${payload.new_value} · ${payload.cost} CP · покупка уже применена`),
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
                notificationStatus.textContent = errorText(error);
              }
            };
            await refreshNotifications();
            notificationPanel.refreshNotifications = refreshNotifications;
          }
          const pollId = globalThis.setInterval(() => {
            if (advancementInboxPoll !== pollId) return;
            const currentPath = (globalThis.location?.hash || "").replace(/^#/, "").split("?")[0];
            if (currentPath !== `/campaigns/${encodeURIComponent(id)}`) {
              globalThis.clearInterval(pollId);
              advancementInboxPoll = null;
              return;
            }
            if (globalThis.document?.visibilityState !== "hidden") {
              refreshAdvancementInbox();
              const notifications = advancementInbox.querySelector(".campaign-notifications");
              notifications?.refreshNotifications?.();
            }
          }, 30000);
          advancementInboxPoll = pollId;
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
