import { card, el, errorText, link, notice } from "../core/dom.mjs";
import { createCampaignRoomNavigation } from "./campaign-room-nav.mjs";

export function createCampaignMembersRenderer({ root, campaignApi }) {
  return async function renderMembers(id) {
    const panel = card("Участники", "Состав кампании и роли.");
    panel.append(createCampaignRoomNavigation(id, "members"));
    panel.append(link(`/campaigns/${id}`, "← К обзору кампании"));
    panel.append(el("p", "loading-state", "Загружаем участников…"));
    root.replaceChildren(panel);
    try {
      const members = await campaignApi.listMembers(id);
      panel.querySelector(".loading-state")?.remove();
      const [canManageRoles, canManageMembers] = await Promise.all([
        campaignApi.hasPermission(id, "campaign.roles.manage"),
        campaignApi.hasPermission(id, "campaign.members.manage")
      ]);
      if (!members.length) panel.append(el("p", "lead", "Участников пока нет."));
      for (const member of members) {
        const row = el("article", "member-row");
        row.append(el("strong", "", member.profile?.display_name || "Игрок"), el("span", "campaign-status", ({ owner: "Владелец", gm: "Мастер", player: "Игрок" })[member.role] || member.role));
        if (member.role !== "owner" && (canManageRoles || (canManageMembers && member.role === "player"))) {
          const controls = el("div", "home-actions");
          if (canManageRoles) {
            const role = el("select", "form-input");
            role.setAttribute("aria-label", `Новая роль: ${member.profile?.display_name || "участник"}`);
            for (const [value, label] of [["player", "Игрок"], ["gm", "Мастер"]]) {
              const option = el("option", "", label);
              option.value = value;
              role.append(option);
            }
            role.value = member.role;
            controls.append(role);
            const change = el("button", "button button-secondary", "Изменить роль");
            change.type = "button";
            change.addEventListener("click", async () => {
              change.disabled = true;
              try { await campaignApi.changeMemberRole(id, member.user_id, role.value); notice(panel, "Роль обновлена.", "success"); }
              catch (error) { notice(panel, errorText(error), "error"); }
              finally { change.disabled = false; }
            });
            controls.append(change);
          }
          if (canManageRoles || (canManageMembers && member.role === "player")) {
            const remove = el("button", "button button-secondary", "Удалить");
            remove.type = "button";
            remove.addEventListener("click", async () => {
              if (!globalThis.confirm("Удалить участника из кампании?")) return;
              remove.disabled = true;
              try { await campaignApi.removeMember(id, member.user_id); row.remove(); }
              catch (error) { notice(panel, errorText(error), "error"); remove.disabled = false; }
            });
            controls.append(remove);
          }
          row.append(controls);
        }
        panel.append(row);
      }
    } catch (error) { notice(panel, errorText(error), "error"); }
  };
}
