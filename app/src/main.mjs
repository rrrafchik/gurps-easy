import config from "../config.mjs";
import { createHttpClient } from "./api/http-client.mjs";
import { createAuthApi } from "./api/auth-api.mjs";
import { createProfileApi } from "./api/profile-api.mjs";
import { createSessionManager } from "./auth/session-manager.mjs";
import { createHashRouter } from "./core/router.mjs";

const root = document.querySelector("#main");
const nav = document.querySelector("#app-nav");
let router;
let profileApi;
let session;

const routes = [
  { path: "/", name: "home" },
  { path: "/login", name: "login" },
  { path: "/register", name: "register" },
  { path: "/recover", name: "recover" },
  { path: "/profile", name: "profile" },
  { path: "/campaigns/new", name: "campaign-create" },
  { path: "/campaigns/:id", name: "campaign-detail" },
  { path: "/campaigns/:id/members", name: "campaign-members" },
  { path: "/campaigns/:id/invitations", name: "campaign-invitations" }
];

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function setNotice(container, message, kind = "info") {
  const notice = element("p", `form-notice notice-${kind}`, message);
  notice.setAttribute("role", "status");
  container.replaceChildren(notice);
}

function safeError(error) {
  if (error?.code === "NETWORK_ERROR" || error?.code === "TIMEOUT") return "Не удалось связаться с сервером. Проверьте подключение и повторите попытку.";
  if (error?.status === 400 || error?.status === 422) return "Проверьте введённые данные.";
  if (error?.status === 401) return "Неверный email или пароль либо срок действия сессии истёк.";
  if (error?.status === 429) return "Слишком много попыток. Немного подождите и попробуйте снова.";
  return "Не удалось выполнить действие. Попробуйте позже.";
}

function updateNavigation() {
  nav.replaceChildren();
  const links = session.getSnapshot().authenticated
    ? [["/", "Кампании"], ["/profile", "Профиль"]]
    : [["/login", "Войти"], ["/register", "Регистрация"]];
  for (const [path, label] of links) {
    const link = element("a", "nav-link", label);
    link.href = `#${path}`;
    nav.append(link);
  }
}

function makeField(form, { name, label, type = "text", required = true, autocomplete, minLength }) {
  const wrapper = element("label", "form-field");
  wrapper.append(element("span", "", label));
  const input = element("input", "form-input");
  input.name = name;
  input.type = type;
  input.required = required;
  if (autocomplete) input.autocomplete = autocomplete;
  if (minLength) input.minLength = minLength;
  if (type === "email") input.inputMode = "email";
  wrapper.append(input);
  form.append(wrapper);
  return input;
}

function makeForm(title, description) {
  const card = element("section", "hero-card compact-card form-card");
  card.append(element("p", "eyebrow", "GURPS Easy · Аккаунт"));
  card.append(element("h1", "", title));
  if (description) card.append(element("p", "lead", description));
  const form = element("form", "auth-form");
  form.noValidate = false;
  const feedback = element("div", "form-feedback");
  card.append(form, feedback);
  return { card, form, feedback };
}

function addSubmit(form, label) {
  const button = element("button", "button button-primary", label);
  button.type = "submit";
  form.append(button);
  return button;
}

function addLink(container, path, label) {
  const link = element("a", "form-link", label);
  link.href = `#${path}`;
  container.append(link);
}

function renderHome() {
  root.replaceChildren();
  if (!session.getSnapshot().authenticated) {
    const card = element("section", "hero-card");
    card.append(element("p", "eyebrow", "GURPS Easy · Рабочее пространство"));
    card.append(element("h1", "", "Ваши кампании. Ваши правила."));
    card.append(element("p", "lead", "Подготовка и проведение кампаний GURPS 4th Edition в одном месте."));
    const actions = element("div", "home-actions");
    addLink(actions, "/login", "Войти");
    addLink(actions, "/register", "Создать аккаунт");
    card.append(actions);
    const grid = element("div", "feature-grid");
    for (const [n, title, description] of [
      ["01", "Кампании", "Общее пространство мастера и игроков."],
      ["02", "Персонажи", "Листы GURPS 4e с отдельными вкладками."],
      ["03", "Правила", "Расчёты отдельно от интерфейса и данных."]
    ]) {
      const item = element("article", "feature-card");
      item.append(element("span", "feature-number", n), element("h2", "", title), element("p", "", description));
      grid.append(item);
    }
    card.append(grid);
    root.append(card);
    return;
  }
  const user = session.getUser();
  const card = element("section", "hero-card compact-card");
  card.append(element("p", "eyebrow", "Личный кабинет"));
  card.append(element("h1", "", `Добро пожаловать, ${user?.user_metadata?.display_name || user?.email || "игрок"}`));
  card.append(element("p", "lead", "Авторизация работает. Управление кампаниями подключим следующим этапом."));
  const actions = element("div", "home-actions");
  addLink(actions, "/profile", "Открыть профиль");
  const logout = element("button", "button button-secondary", "Выйти");
  logout.type = "button";
  logout.addEventListener("click", async () => {
    logout.disabled = true;
    try { await session.signOut(); router.navigate("/login"); }
    catch { router.navigate("/login"); }
  });
  actions.append(logout);
  card.append(actions);
  root.append(card);
}

function renderLogin() {
  const { card, form, feedback } = makeForm("С возвращением", "Войдите, чтобы продолжить работу с кампаниями.");
  const email = makeField(form, { name: "email", label: "Email", type: "email", autocomplete: "email" });
  const password = makeField(form, { name: "password", label: "Пароль", type: "password", autocomplete: "current-password" });
  const submit = addSubmit(form, "Войти");
  addLink(card, "/recover", "Забыли пароль?");
  addLink(card, "/register", "Создать аккаунт");
  form.addEventListener("submit", async event => {
    event.preventDefault();
    submit.disabled = true;
    feedback.replaceChildren();
    try {
      await session.signIn({ email: email.value, password: password.value });
      router.navigate("/");
    } catch (error) { setNotice(feedback, safeError(error), "error"); }
    finally { submit.disabled = false; }
  });
  root.replaceChildren(card);
}

function renderRegister() {
  const { card, form, feedback } = makeForm("Создать аккаунт", "Для начала укажите имя, email и пароль.");
  const displayName = makeField(form, { name: "displayName", label: "Имя", autocomplete: "name", minLength: 1 });
  const email = makeField(form, { name: "email", label: "Email", type: "email", autocomplete: "email" });
  const password = makeField(form, { name: "password", label: "Пароль (не менее 8 символов)", type: "password", autocomplete: "new-password", minLength: 8 });
  const submit = addSubmit(form, "Зарегистрироваться");
  addLink(card, "/login", "Уже есть аккаунт? Войти");
  form.addEventListener("submit", async event => {
    event.preventDefault();
    submit.disabled = true;
    try {
      const result = await session.signUp({ displayName: displayName.value, email: email.value, password: password.value });
      if (result?.authenticated) router.navigate("/");
      else setNotice(feedback, "Аккаунт создан. Если для проекта включено подтверждение email, проверьте почту, затем войдите.", "success");
    } catch (error) { setNotice(feedback, safeError(error), "error"); }
    finally { submit.disabled = false; }
  });
  root.replaceChildren(card);
}

function renderRecover() {
  const { card, form, feedback } = makeForm("Восстановление доступа", "Отправим письмо, если для этого адреса существует аккаунт.");
  const email = makeField(form, { name: "email", label: "Email", type: "email", autocomplete: "email" });
  const submit = addSubmit(form, "Отправить ссылку");
  addLink(card, "/login", "Вернуться ко входу");
  form.addEventListener("submit", async event => {
    event.preventDefault();
    submit.disabled = true;
    try {
      await authApi.recoverPassword(email.value, globalThis.location.origin);
      setNotice(feedback, "Если аккаунт существует, письмо со ссылкой для восстановления отправлено.", "success");
    } catch (error) { setNotice(feedback, safeError(error), "error"); }
    finally { submit.disabled = false; }
  });
  root.replaceChildren(card);
}

async function renderProfile() {
  const user = session.getUser();
  if (!user?.id) { router.navigate("/login"); return; }
  const { card, form, feedback } = makeForm("Профиль", user.email || "");
  const loading = element("p", "lead", "Загружаем профиль…");
  card.insertBefore(loading, form);
  root.replaceChildren(card);
  try {
    const profile = await profileApi.getCurrent(user.id);
    loading.remove();
    const name = makeField(form, { name: "displayName", label: "Отображаемое имя", autocomplete: "name" });
    name.value = profile?.display_name || "";
    const localeLabel = element("label", "form-field");
    localeLabel.append(element("span", "", "Язык интерфейса"));
    const locale = element("select", "form-input");
    for (const [value, label] of [["ru", "Русский"], ["en", "English"]]) {
      const option = element("option", "", label);
      option.value = value;
      locale.append(option);
    }
    locale.value = profile?.locale || "ru";
    localeLabel.append(locale);
    form.append(localeLabel);
    const submit = addSubmit(form, "Сохранить профиль");
    form.addEventListener("submit", async event => {
      event.preventDefault();
      submit.disabled = true;
      try {
        await profileApi.updateCurrent(user.id, { displayName: name.value, locale: locale.value });
        setNotice(feedback, "Профиль сохранён.", "success");
      } catch (error) { setNotice(feedback, safeError(error), "error"); }
      finally { submit.disabled = false; }
    });
  } catch (error) {
    loading.textContent = safeError(error);
  }
}

function renderPlaceholder(route) {
  const labels = {
    "campaign-create": "Новая кампания",
    "campaign-detail": "Кампания",
    "campaign-members": "Участники",
    "campaign-invitations": "Приглашения",
    "not-found": "Страница не найдена"
  };
  const card = element("section", "hero-card compact-card");
  card.append(element("p", "eyebrow", "GURPS Easy"), element("h1", "", labels[route.name] || labels["not-found"]));
  card.append(element("p", "lead", "Этот экран будет реализован в следующих этапах."));
  root.replaceChildren(card);
}

const authApi = (() => {
  const http = createHttpClient({
    baseUrl: config.supabaseUrl,
    apiKey: config.supabaseAnonKey,
    getAccessToken: () => session?.getAccessToken() || null
  });
  const api = createAuthApi(http);
  session = createSessionManager({ authApi: api, onChange: updateNavigation });
  profileApi = createProfileApi(http, session);
  return api;
})();

function renderRoute(route) {
  if (route.name === "home") return renderHome();
  if (["login", "register", "recover"].includes(route.name)) {
    if (session.getSnapshot().authenticated && route.name !== "recover") return router.navigate("/");
    if (route.name === "login") return renderLogin();
    if (route.name === "register") return renderRegister();
    return renderRecover();
  }
  if (route.name === "profile") {
    if (!session.getSnapshot().authenticated) return router.navigate("/login");
    return renderProfile();
  }
  if (["campaign-create", "campaign-detail", "campaign-members", "campaign-invitations"].includes(route.name) &&
      !session.getSnapshot().authenticated) return router.navigate("/login");
  return renderPlaceholder(route);
}

async function start() {
  if (!config.supabaseUrl || !config.supabaseAnonKey) {
    root.textContent = "Не настроено подключение к Supabase. Проверьте app/config.mjs.";
    return;
  }
  updateNavigation();
  try { await session.initialize(); }
  catch { /* Сеть недоступна: сохраняем refresh token и даём пользователю повторить вход позже. */ }
  router = createHashRouter({ routes, onRoute: renderRoute });
  router.current();
}

start().catch(() => { root.textContent = "Не удалось запустить приложение. Проверьте конфигурацию и обновите страницу."; });
