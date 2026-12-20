import { button, card, el, errorText, field, link, notice } from "../core/dom.mjs";

export function createCampaignDetailRenderer({ root, getRouter, campaignApi }) {
  return async function renderCampaignDetail(id) {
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
      const links = el("div", "home-actions");
      links.append(link(`/campaigns/${id}/members`, "Участники", "campaign-section-link"));
      links.append(link(`/campaigns/${id}/characters`, "Персонажи", "campaign-section-link"));
      panel.append(links);

      let canEdit = false;
      let canArchive = false;
      let canViewInvitations = false;
      try {
        [canEdit, canArchive, canViewInvitations] = await Promise.all([
          campaignApi.hasPermission(id, "campaign.edit"),
          campaignApi.hasPermission(id, "campaign.archive"),
          campaignApi.hasPermission(id, "invitation.view")
        ]);
        if (canViewInvitations) links.append(link(`/campaigns/${id}/invitations`, "Приглашения"));
      } catch (error) {
        notice(panel, `Не удалось загрузить дополнительные действия кампании. Основная навигация доступна. ${errorText(error)}`, "error");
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
