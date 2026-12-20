import { button, card, el, errorText, field, notice, selectField } from "../core/dom.mjs";

export function createProfileRenderer({ root, session, profileApi }) {
  return async function renderProfile() {
    const user = session.getUser();
    const panel = card("Профиль", user?.email || "");
    panel.append(el("p", "loading-state", "Загружаем профиль…"));
    root.replaceChildren(panel);
    try {
      const profile = await profileApi.getCurrent(user.id);
      panel.lastChild.remove();
      const form = el("form", "auth-form");
      const name = field(form, "displayName", "Отображаемое имя", { value: profile?.display_name || "", maxLength: 80 });
      const locale = selectField(form, "locale", "Язык", [["ru", "Русский"], ["en", "English"]]);
      locale.value = profile?.locale || "ru";
      const submit = button("Сохранить");
      form.append(submit);
      panel.append(form);
      form.addEventListener("submit", async event => {
        event.preventDefault();
        submit.disabled = true;
        try {
          await profileApi.updateCurrent(user.id, { displayName: name.value, locale: locale.value });
          notice(panel, "Профиль сохранён.", "success");
        } catch (error) {
          notice(panel, errorText(error), "error");
        } finally {
          submit.disabled = false;
        }
      });
    } catch (error) {
      panel.lastChild.textContent = errorText(error);
    }
  };
}
