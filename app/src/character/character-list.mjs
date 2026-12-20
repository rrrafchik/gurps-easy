import { card, el, errorText, link } from "../core/dom.mjs";

export function createCharacterListRenderer({ root, session, campaignApi, characterApi }) {
  return function renderCharacterList(id) {
    const panel = card("Персонажи кампании", "Листы персонажей участников этой кампании.");
    panel.append(link(`/campaigns/${id}`, "← К кампании"));
    const actions = el("div", "home-actions");
    actions.append(link(`/campaigns/${id}/characters/new`, "Создать персонажа", "button button-primary"));
    panel.append(actions);
    const list = el("div", "campaign-list");
    list.append(el("p", "loading-state", "Загружаем персонажей…"));
    panel.append(list);
    root.replaceChildren(panel);
    return characterApi.list(id).then(async items => {
      list.replaceChildren();
      const currentUserId = session.getUser()?.id;
      const canManageAll = await campaignApi.hasPermission(id, "character.manage").catch(() => false);
      if (!items.length) {
        list.append(el("p", "lead", "В этой кампании пока нет персонажей."));
        return;
      }
      for (const item of items) {
        const row = el("article", "feature-card campaign-card");
        const canSeeIdentity = item.owner_id === currentUserId || canManageAll || item.visible_sections?.general !== false;
        row.append(
          el("h2", "", canSeeIdentity ? item.name : "Персонаж · личность скрыта"),
          el("p", "", canSeeIdentity ? (item.concept || "Концепция не указана") : "Общая информация скрыта владельцем")
        );
        row.append(el("span", "campaign-status", `Версия ${item.version}`));
        row.append(link(`/characters/${item.id}`, "Открыть лист", "button button-secondary"));
        list.append(row);
      }
    }).catch(error => list.replaceChildren(el("p", "notice-error", errorText(error))));
  };
}
