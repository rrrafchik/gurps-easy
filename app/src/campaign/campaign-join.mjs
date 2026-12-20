import { button, card, el, errorText, field, link, notice } from "../core/dom.mjs";

function rpcErrorMessage(error) {
  const code = error?.code || error?.payload?.code;
  if (code === "P0001" || code === "P0003") return "Код приглашения не подходит, истёк или уже использован.";
  return errorText(error);
}

export function createCampaignJoinRenderer({ root, getRouter, campaignApi }) {
  return function renderJoin() {
    const panel = card("Вступить в кампанию", "Введите 10-символьный код приглашения.");
    const form = el("form", "auth-form");
    const code = field(form, "code", "Код приглашения", { maxLength: 12 });
    const submit = button("Вступить");
    form.append(submit);
    panel.append(form);
    root.replaceChildren(panel);
    form.addEventListener("submit", async event => {
      event.preventDefault();
      submit.disabled = true;
      try {
        const result = await campaignApi.redeemInvitation(code.value);
        const row = Array.isArray(result) ? result[0] : result;
        notice(panel, "Вы вступили в кампанию.", "success");
        getRouter().navigate(`/campaigns/${row.campaign_id}`);
      } catch (error) {
        notice(panel, rpcErrorMessage(error), "error");
      } finally {
        submit.disabled = false;
      }
    });
  };
}
