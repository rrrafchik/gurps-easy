import { card, el, errorText, link } from "../core/dom.mjs";
import { createCampaignRoomNavigation } from "../campaign/campaign-room-nav.mjs";

export function createCharacterListRenderer({ root, session, campaignApi, characterApi, characterStateApi }) {
  return function renderCharacterList(id) {
    const panel = card("Персонажи кампании", "Листы персонажей участников этой кампании.");
    panel.append(createCampaignRoomNavigation(id, "characters"));
    panel.append(link(`/campaigns/${id}`, "← К обзору кампании"));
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
      if (canManageAll && characterStateApi) {
        const overview = el("section", "feature-card character-group-state");
        overview.append(el("h2", "", "Состояние группы"));
        const overviewList = el("div", "campaign-list");
        overviewList.append(el("p", "loading-state", "Загружаем HP и FP группы…"));
        overview.append(overviewList);
        panel.insertBefore(overview, list);
        try {
          const states = await characterStateApi.listCampaign(id);
          overviewList.replaceChildren();
          if (!states.length) {
            overviewList.append(el("p", "lead", "Нет доступных состояний персонажей."));
          }
          for (const state of states) {
            const row = el("article", "campaign-card character-group-state-row");
            row.append(el("h3", "", state.character_name));
            const values = el("div", "character-derived-grid");
            for (const [label, current, maximum] of [
              ["HP", state.current_hp, state.maximum_hp],
              ["FP", state.current_fp, state.maximum_fp]
            ]) {
              const item = el("div", "derived-stat");
              item.append(el("span", "derived-stat-label", label), el("strong", "derived-stat-value", `${current} / ${maximum}`));
              values.append(item);
            }
            row.append(values, link(`/characters/${state.character_id}`, "Открыть лист", "button button-secondary"));
            overviewList.append(row);
          }
        } catch (error) {
          overviewList.replaceChildren(el("p", "notice-error", errorText(error)));
        }
      }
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
        row.append(link(`/characters/${item.id}`, "Открыть лист", "button button-secondary"));
        list.append(row);
      }
    }).catch(error => list.replaceChildren(el("p", "notice-error", errorText(error))));
  };
}
