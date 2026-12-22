import { el, link } from "../core/dom.mjs";

export function createCampaignRoomNavigation(campaignId, current = "overview") {
  const nav = el("nav", "campaign-room-nav");
  nav.setAttribute("aria-label", "Разделы игровой комнаты");
  const items = [
    ["overview", "Обзор", `/campaigns/${campaignId}`],
    ["characters", "Персонажи", `/campaigns/${campaignId}/characters`],
    ["members", "Участники", `/campaigns/${campaignId}/members`],
    ["invitations", "Приглашения", `/campaigns/${campaignId}/invitations`]
  ];
  for (const [key, label, path] of items) {
    const item = link(path, label, `campaign-room-nav-link${key === current ? " is-active" : ""}`);
    if (key === current) item.setAttribute("aria-current", "page");
    nav.append(item);
  }
  for (const [label, milestone] of [["Броски", "GE-023"], ["Материалы", "GE-024"], ["Журнал", "GE-023"]]) {
    const item = el("span", "campaign-room-nav-link is-pending", label);
    item.setAttribute("aria-label", `${label}: появится в ${milestone}`);
    item.setAttribute("aria-disabled", "true");
    nav.append(item);
  }
  return nav;
}
