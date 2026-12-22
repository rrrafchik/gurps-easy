import { button, card, el, errorText, field, link, notice, selectField } from "../core/dom.mjs";
import { createCampaignRoomNavigation } from "./campaign-room-nav.mjs";

export function createCampaignInvitationsRenderer({ root, campaignApi }) {
  return async function renderInvitations(id) {
    const panel = card("Приглашения", "Создайте код и передайте его игроку. Полный код показывается только один раз.");
    panel.append(createCampaignRoomNavigation(id, "overview"));
    panel.append(link(`/campaigns/${id}`, "← К обзору кампании"));
    let canView;
    let canCreate;
    let canRevoke;
    let canManageRoles;
    try {
      [canView, canCreate, canRevoke, canManageRoles] = await Promise.all([
        campaignApi.hasPermission(id, "invitation.view"),
        campaignApi.hasPermission(id, "invitation.create"),
        campaignApi.hasPermission(id, "invitation.revoke"),
        campaignApi.hasPermission(id, "campaign.roles.manage")
      ]);
    } catch (error) {
      notice(panel, `Не удалось проверить права доступа. ${errorText(error)}`, "error");
      root.replaceChildren(panel);
      return;
    }
    if (!canView) {
      notice(panel, "У вас нет доступа к приглашениям этой кампании.", "error");
      root.replaceChildren(panel);
      return;
    }
    const codeBox = el("div", "invitation-code");
    if (canCreate) {
      const form = el("form", "auth-form");
      const roleOptions = [["player", "Игрок"]];
      if (canManageRoles) roleOptions.push(["gm", "Мастер"]);
      const role = selectField(form, "role", "Роль", roleOptions);
      const expires = selectField(form, "expires", "Срок действия", [["1 day", "1 день"], ["7 days", "7 дней"], ["30 days", "30 дней"]]);
      const maxUses = field(form, "maxUses", "Количество использований", { type: "number", value: "1" });
      maxUses.min = "1";
      maxUses.max = "1000";
      const submit = button("Создать приглашение");
      form.append(submit);
      panel.append(form);
      form.addEventListener("submit", async event => {
        event.preventDefault();
        submit.disabled = true;
        codeBox.replaceChildren();
        try {
          const result = await campaignApi.createInvitation(id, { role: role.value, expiresIn: expires.value, maxUses: Number(maxUses.value) });
          const row = Array.isArray(result) ? result[0] : result;
          codeBox.append(el("p", "lead", "Скопируйте код и отправьте участникам:"), el("code", "invitation-code-value", row.code));
          const copy = el("button", "button button-secondary", "Копировать код");
          copy.type = "button";
          copy.addEventListener("click", async () => {
            try { await navigator.clipboard.writeText(row.code); copy.textContent = "Скопировано"; }
            catch { notice(panel, "Не удалось скопировать код. Выделите его и скопируйте вручную.", "error"); }
          });
          codeBox.append(copy);
          await loadList();
        } catch (error) { notice(panel, errorText(error), "error"); }
        finally { submit.disabled = false; }
      });
    }
    const list = el("div", "campaign-list");
    list.append(el("p", "loading-state", "Загружаем приглашения…"));
    panel.append(codeBox, list);
    root.replaceChildren(panel);
    async function loadList() {
      try {
        const items = await campaignApi.listInvitations(id);
        list.replaceChildren();
        for (const item of items) {
          const row = el("article", "member-row");
          row.append(el("strong", "", item.role === "gm" ? "Мастер" : "Игрок"));
          row.append(el("span", "", `${item.used_count}/${item.max_uses} · до ${new Date(item.expires_at).toLocaleString("ru-RU")}`));
          if (canRevoke && !item.revoked_at && item.used_count < item.max_uses && new Date(item.expires_at) > new Date()) {
            const revoke = el("button", "button button-secondary", "Отозвать");
            revoke.type = "button";
            revoke.addEventListener("click", async () => {
              revoke.disabled = true;
              try { await campaignApi.revokeInvitation(item.id); await loadList(); }
              catch (error) { notice(panel, errorText(error), "error"); revoke.disabled = false; }
            });
            row.append(revoke);
          } else row.append(el("span", "campaign-status", item.revoked_at ? "Отозвано" : "Недействительно"));
          list.append(row);
        }
        if (!items.length) list.append(el("p", "lead", "Приглашений пока нет."));
      } catch (error) { list.replaceChildren(el("p", "notice-error", errorText(error))); }
    }
    await loadList();
  };
}
