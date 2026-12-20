import { button, card, el, errorText, field, link, notice } from "../core/dom.mjs";

export function createAuthViews({ root, getRouter, session, authApi }) {
  let recoveryAccessToken = null;
  let recoveryRedirectError = null;
  let passwordWasReset = false;

  function setRecoveryContext({ accessToken, error }) {
    recoveryAccessToken = accessToken || null;
    recoveryRedirectError = error || null;
  }

  function renderAuth(route) {
    const isRegister = route === "register";
    const isRecover = route === "recover";
    const panel = card(isRegister ? "Создать аккаунт" : isRecover ? "Восстановление доступа" : "С возвращением",
      isRegister ? "Укажите имя, email и пароль." : isRecover ? "Отправим ссылку для восстановления доступа." : "Войдите, чтобы открыть свои кампании.");
    const form = el("form", "auth-form");
    if (isRegister) field(form, "displayName", "Имя", { maxLength: 80 });
    const email = field(form, "email", "Email", { type: "email" });
    const password = isRecover ? null : field(form, "password", "Пароль", { type: "password" });
    if (password && isRegister) password.minLength = 8;
    const submit = button(isRegister ? "Зарегистрироваться" : isRecover ? "Отправить ссылку" : "Войти");
    form.append(submit);
    panel.append(form);
    panel.append(link(isRecover || isRegister ? "/login" : "/recover", isRecover || isRegister ? "Вернуться ко входу" : "Забыли пароль?"));
    if (!isRegister && !isRecover) panel.append(link("/register", "Создать аккаунт"));
    if (!isRegister && !isRecover && passwordWasReset) {
      notice(panel, "Пароль успешно изменён. Теперь войдите с новым паролем.", "success");
      passwordWasReset = false;
    }
    form.addEventListener("submit", async event => {
      event.preventDefault();
      submit.disabled = true;
      try {
        if (isRegister) {
          const result = await session.signUp({ displayName: form.elements.displayName.value, email: email.value, password: password.value });
          if (result?.authenticated) getRouter().navigate("/");
          else notice(panel, "Аккаунт создан. Теперь войдите в систему.", "success");
        } else if (isRecover) {
          await authApi.recoverPassword(email.value, `${globalThis.location.origin}/#/reset-password`);
          notice(panel, "Если аккаунт существует, письмо для восстановления отправлено.", "success");
        } else {
          await session.signIn({ email: email.value, password: password.value });
          getRouter().navigate("/");
        }
      } catch (error) { notice(panel, errorText(error), "error"); }
      finally { submit.disabled = false; }
    });
    root.replaceChildren(panel);
  }

  function renderPasswordReset() {
    const panel = card("Задать новый пароль", "Придумайте новый пароль для своего аккаунта.");
    if (recoveryRedirectError || !recoveryAccessToken) {
      notice(panel, recoveryRedirectError
        ? "Ссылка восстановления недействительна или устарела. Запросите новое письмо."
        : "Ссылка восстановления не содержит действительного токена. Запросите новое письмо.", "error");
      panel.append(link("/recover", "Запросить новую ссылку"));
      root.replaceChildren(panel);
      return;
    }
    const form = el("form", "auth-form");
    const password = field(form, "password", "Новый пароль", { type: "password" });
    password.minLength = 8;
    password.autocomplete = "new-password";
    const confirmation = field(form, "confirmation", "Повторите новый пароль", { type: "password" });
    confirmation.minLength = 8;
    confirmation.autocomplete = "new-password";
    const submit = button("Сохранить новый пароль");
    form.append(submit);
    panel.append(form, link("/login", "Вернуться ко входу"));
    root.replaceChildren(panel);
    form.addEventListener("submit", async event => {
      event.preventDefault();
      if (password.value.length < 8) {
        password.setCustomValidity("Пароль должен содержать не менее 8 символов.");
        password.reportValidity();
        return;
      }
      password.setCustomValidity("");
      if (password.value !== confirmation.value) {
        confirmation.setCustomValidity("Пароли не совпадают.");
        confirmation.reportValidity();
        return;
      }
      confirmation.setCustomValidity("");
      submit.disabled = true;
      try {
        await authApi.updatePassword(recoveryAccessToken, password.value);
        recoveryAccessToken = null;
        recoveryRedirectError = null;
        passwordWasReset = true;
        getRouter().navigate("/login");
      } catch (error) {
        if (error?.status === 400 || error?.status === 401 || error?.status === 403) {
          notice(panel, "Ссылка восстановления истекла или уже использована. Запросите новое письмо.", "error");
          recoveryAccessToken = null;
        } else notice(panel, errorText(error), "error");
      } finally { submit.disabled = false; }
    });
  }

  return { renderAuth, renderPasswordReset, setRecoveryContext };
}
