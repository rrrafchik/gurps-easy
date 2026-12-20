import { button, card, el, errorText, field, notice } from "../core/dom.mjs";

export function createCampaignCreateRenderer({ root, getRouter, campaignApi }) {
  return function renderCreateCampaign() {
    const panel = card("Новая кампания", "Создайте пространство для мастера и игроков.");
    const form = el("form", "auth-form");
    const title = field(form, "title", "Название", { maxLength: 120 });
    const summary = field(form, "summary", "Краткое описание", { required: false, maxLength: 280 });
    const description = field(form, "description", "Описание", { required: false, maxLength: 10000, rows: 5 });
    const submit = button("Создать кампанию");
    form.append(submit);
    panel.append(form);
    root.replaceChildren(panel);
    form.addEventListener("submit", async event => {
      event.preventDefault();
      submit.disabled = true;
      try {
        const campaign = await campaignApi.create({ title: title.value, summary: summary.value, description: description.value });
        getRouter().navigate(`/campaigns/${campaign.id}`);
      } catch (error) {
        notice(panel, errorText(error), "error");
      } finally {
        submit.disabled = false;
      }
    });
  };
}
