import { card, el, errorText, link } from "../core/dom.mjs";

export function createCampaignHomeRenderer({ root, campaignApi }) {
  return async function renderHome() {
    const panel = card("Ваши кампании", "Создавайте игровые пространства и приглашайте участников.");
    const actions = el("div", "home-actions");
    actions.append(link("/campaigns/new", "Новая кампания", "button button-primary"), link("/join", "Вступить по коду"));
    panel.append(actions);
    const list = el("div", "campaign-list");
    list.setAttribute("aria-live", "polite");
    list.append(el("p", "loading-state", "Загружаем кампании…"));
    panel.append(list);
    root.replaceChildren(panel);
    try {
      const campaigns = await campaignApi.list();
      list.replaceChildren();
      if (!campaigns.length) {
        list.append(el("p", "lead", "Пока нет кампаний. Создайте первую или вступите по приглашению."));
        return;
      }
      for (const campaign of campaigns) {
        const item = el("article", "feature-card campaign-card");
        item.append(el("h2", "", campaign.title), el("p", "", campaign.summary || "Без краткого описания"));
        item.append(el("span", "campaign-status", campaign.status === "active" ? "Активна" : campaign.status));
        item.append(link(`/campaigns/${campaign.id}`, "Открыть", "button button-secondary"));
        list.append(item);
      }
    } catch (error) {
      list.replaceChildren(el("p", "notice-error", errorText(error)));
    }
  };
}
