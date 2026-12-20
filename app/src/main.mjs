import config from "../config.mjs";
import { createHttpClient } from "./api/http-client.mjs";
import { createAuthApi } from "./api/auth-api.mjs";
import { createProfileApi } from "./api/profile-api.mjs";
import { createCampaignApi } from "./api/campaign-api.mjs";
import { createCharacterApi } from "./api/character-api.mjs";
import { createSessionManager } from "./auth/session-manager.mjs";
import { createHashRouter } from "./core/router.mjs";
import { createCharacterEditorRenderer } from "./character/character-editor.mjs";
import { createCharacterListRenderer } from "./character/character-list.mjs";
import { button, card, el, errorText, field, link, notice, selectField } from "./core/dom.mjs";
import { parseRecoveryRedirect } from "./auth/recovery-flow.mjs";

const root = document.querySelector("#main");
const nav = document.querySelector("#app-nav");
let router;
let session;
let profileApi;
let campaignApi;
let characterApi;
let recoveryAccessToken = null;
let recoveryRedirectError = null;
let passwordWasReset = false;

const routes = [
  { path: "/", name: "home" }, { path: "/login", name: "login" },
  { path: "/register", name: "register" }, { path: "/recover", name: "recover" },
  { path: "/reset-password", name: "reset-password" },
  { path: "/profile", name: "profile" }, { path: "/campaigns/new", name: "campaign-create" },
  { path: "/campaigns/:id", name: "campaign-detail" },
  { path: "/campaigns/:id/members", name: "campaign-members" },
  { path: "/campaigns/:id/invitations", name: "campaign-invitations" },
  { path: "/campaigns/:id/characters", name: "character-list" },
  { path: "/campaigns/:id/characters/new", name: "character-create" },
  { path: "/characters/:id", name: "character-edit" },
  { path: "/join", name: "campaign-join" }
];

function updateNavigation() {
  nav.replaceChildren();
  const authenticated = session.getSnapshot().authenticated;
  const items = authenticated
    ? [["/", "Кампании"], ["/campaigns/new", "Создать"], ["/join", "Вступить"], ["/profile", "Профиль"]]
    : [["/login", "Войти"], ["/register", "Регистрация"]];
  for (const [path, label] of items) nav.append(link(path, label, "nav-link"));
  if (authenticated) {
    const logout = el("button", "button button-secondary nav-logout", "Выйти");
    logout.type = "button";
    logout.addEventListener("click", async () => {
      logout.disabled = true;
      try { await session.signOut(); } catch { /* локальная сессия очищается менеджером всегда */ }
      router?.navigate("/login");
    });
    nav.append(logout);
  }
}
function rpcErrorMessage(error) {
  const code = error?.code || error?.payload?.code;
  if (code === "P0001" || code === "P0003") return "Код приглашения не подходит, истёк или уже использован.";
  return errorText(error);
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
  form.append(submit); panel.append(form);
  panel.append(link(isRecover || isRegister ? "/login" : "/recover", isRecover || isRegister ? "Вернуться ко входу" : "Забыли пароль?"));
  if (!isRegister && !isRecover) panel.append(link("/register", "Создать аккаунт"));
  if (!isRegister && !isRecover && passwordWasReset) {
    notice(panel, "Пароль успешно изменён. Теперь войдите с новым паролем.", "success");
    passwordWasReset = false;
  }
  form.addEventListener("submit", async event => {
    event.preventDefault(); submit.disabled = true;
    try {
      if (isRegister) {
        const result = await session.signUp({ displayName: form.elements.displayName.value, email: email.value, password: password.value });
        if (result?.authenticated) router.navigate("/");
        else notice(panel, "Аккаунт создан. Теперь войдите в систему.", "success");
      } else if (isRecover) {
        await authApi.recoverPassword(email.value, `${globalThis.location.origin}/#/reset-password`);
        notice(panel, "Если аккаунт существует, письмо для восстановления отправлено.", "success");
      } else { await session.signIn({ email: email.value, password: password.value }); router.navigate("/"); }
    } catch (error) { notice(panel, errorText(error), "error"); }
    finally { submit.disabled = false; }
  });
  root.replaceChildren(panel);
}
async function renderHome() {
  const panel = card("Ваши кампании", "Создавайте игровые пространства и приглашайте участников.");
  const actions = el("div", "home-actions");
  actions.append(link("/campaigns/new", "Новая кампания", "button button-primary"), link("/join", "Вступить по коду"));
  panel.append(actions);
  const list = el("div", "campaign-list"); list.setAttribute("aria-live", "polite");
  list.append(el("p", "loading-state", "Загружаем кампании…")); panel.append(list);
  root.replaceChildren(panel);
  try {
    const campaigns = await campaignApi.list();
    list.replaceChildren();
    if (!campaigns.length) {
      list.append(el("p", "lead", "Пока нет кампаний. Создайте первую или вступите по приглашению."));
      return;
    }
    for (const campaign of campaigns) {
      const item = el("article", "feature-card campaign-card");
      item.append(el("h2", "", campaign.title), el("p", "", campaign.summary || "Без краткого описания"));
      item.append(el("span", "campaign-status", campaign.status === "active" ? "Активна" : campaign.status));
      item.append(link(`/campaigns/${campaign.id}`, "Открыть", "button button-secondary"));
      list.append(item);
    }
  } catch (error) { list.replaceChildren(el("p", "notice-error", errorText(error))); }
}
async function renderProfile() {
  const user = session.getUser();
  const panel = card("Профиль", user?.email || "");
  panel.append(el("p", "loading-state", "Загружаем профиль…")); root.replaceChildren(panel);
  try {
    const profile = await profileApi.getCurrent(user.id);
    panel.lastChild.remove();
    const form = el("form", "auth-form");
    const name = field(form, "displayName", "Отображаемое имя", { value: profile?.display_name || "", maxLength: 80 });
    const locale = selectField(form, "locale", "Язык", [["ru", "Русский"], ["en", "English"]]);
    locale.value = profile?.locale || "ru";
    const submit = button("Сохранить"); form.append(submit); panel.append(form);
    form.addEventListener("submit", async event => {
      event.preventDefault(); submit.disabled = true;
      try { await profileApi.updateCurrent(user.id, { displayName: name.value, locale: locale.value }); notice(panel, "Профиль сохранён.", "success"); }
      catch (error) { notice(panel, errorText(error), "error"); }
      finally { submit.disabled = false; }
    });
  } catch (error) { panel.lastChild.textContent = errorText(error); }
}
async function renderCreateCampaign() {
  const panel = card("Новая кампания", "Создайте пространство для мастера и игроков.");
  const form = el("form", "auth-form");
  const title = field(form, "title", "Название", { maxLength: 120 });
  const summary = field(form, "summary", "Краткое описание", { required: false, maxLength: 280 });
  const description = field(form, "description", "Описание", { required: false, maxLength: 10000, rows: 5 });
  const submit = button("Создать кампанию"); form.append(submit); panel.append(form); root.replaceChildren(panel);
  form.addEventListener("submit", async event => {
    event.preventDefault(); submit.disabled = true;
    try { const campaign = await campaignApi.create({ title: title.value, summary: summary.value, description: description.value }); router.navigate(`/campaigns/${campaign.id}`); }
    catch (error) { notice(panel, errorText(error), "error"); }
    finally { submit.disabled = false; }
  });
}
async function renderCampaignDetail(id) {
  const panel = card("Кампания", "Загружаем данные…"); root.replaceChildren(panel);
  try {
    const campaign = await campaignApi.get(id);
    if (!campaign) { panel.lastChild.textContent = "Кампания не найдена или у вас нет доступа."; return; }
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
      const save = button("Сохранить изменения"); form.append(save); panel.append(form);
      form.addEventListener("submit", async event => {
        event.preventDefault(); save.disabled = true;
        try { await campaignApi.update(id, { title: title.value, summary: summary.value, description: description.value }); notice(panel, "Кампания сохранена.", "success"); panel.querySelector("h1").textContent = title.value.trim(); }
        catch (error) { notice(panel, errorText(error), "error"); }
        finally { save.disabled = false; }
      });
    }
    if (canArchive) {
      const archive = el("button", "button button-secondary", "Архивировать кампанию"); archive.type = "button"; panel.append(archive);
      archive.addEventListener("click", async () => {
        if (!globalThis.confirm("Архивировать кампанию? Она исчезнет из активного списка.")) return;
        archive.disabled = true;
        try { await campaignApi.archive(id); router.navigate("/"); }
        catch (error) { notice(panel, errorText(error), "error"); archive.disabled = false; }
      });
    }
  } catch (error) { panel.lastChild.textContent = errorText(error); }
}
async function renderMembers(id) {
  const panel = card("Участники", "Состав кампании и роли.");
  panel.append(link(`/campaigns/${id}`, "← К кампании")); panel.append(el("p", "loading-state", "Загружаем участников…")); root.replaceChildren(panel);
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
          for (const [value, label] of [["player", "Игрок"], ["gm", "Мастер"]]) { const opt = el("option", "", label); opt.value = value; role.append(opt); }
          role.value = member.role; controls.append(role);
          const change = el("button", "button button-secondary", "Изменить роль"); change.type = "button";
          change.addEventListener("click", async () => { change.disabled = true; try { await campaignApi.changeMemberRole(id, member.user_id, role.value); notice(panel, "Роль обновлена.", "success"); } catch (error) { notice(panel, errorText(error), "error"); } finally { change.disabled = false; } });
          controls.append(change);
        }
        if (canManageRoles || (canManageMembers && member.role === "player")) {
          const remove = el("button", "button button-secondary", "Удалить"); remove.type = "button";
          remove.addEventListener("click", async () => { if (!confirm("Удалить участника из кампании?")) return; remove.disabled = true; try { await campaignApi.removeMember(id, member.user_id); row.remove(); } catch (error) { notice(panel, errorText(error), "error"); remove.disabled = false; } });
          controls.append(remove);
        }
        row.append(controls);
      }
      panel.append(row);
    }
  } catch (error) { notice(panel, errorText(error), "error"); }
}
async function renderInvitations(id) {
  const panel = card("Приглашения", "Создайте код и передайте его игроку. Полный код показывается только один раз.");
  panel.append(link(`/campaigns/${id}`, "← К кампании"));
  const userId = session.getUser()?.id;
  const [canView, canCreate, canRevoke, canManageRoles] = await Promise.all([
    campaignApi.hasPermission(id, "invitation.view"),
    campaignApi.hasPermission(id, "invitation.create"),
    campaignApi.hasPermission(id, "invitation.revoke"),
    campaignApi.hasPermission(id, "campaign.roles.manage")
  ]);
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
    const maxUses = field(form, "maxUses", "Количество использований", { type: "number", value: "1" }); maxUses.min = "1"; maxUses.max = "1000";
    const submit = button("Создать приглашение"); form.append(submit); panel.append(form);
    form.addEventListener("submit", async event => {
      event.preventDefault(); submit.disabled = true; codeBox.replaceChildren();
      try {
        const result = await campaignApi.createInvitation(id, { role: role.value, expiresIn: expires.value, maxUses: Number(maxUses.value) });
        const row = Array.isArray(result) ? result[0] : result;
        codeBox.append(el("p", "lead", "Скопируйте код и отправьте участникам:"), el("code", "invitation-code-value", row.code));
        const copy = el("button", "button button-secondary", "Копировать код"); copy.type = "button";
        copy.addEventListener("click", async () => {
          try { await navigator.clipboard.writeText(row.code); copy.textContent = "Скопировано"; }
          catch { notice(panel, "Не удалось скопировать код. Выделите его и скопируйте вручную.", "error"); }
        });
        codeBox.append(copy); await loadList();
      } catch (error) { notice(panel, errorText(error), "error"); }
      finally { submit.disabled = false; }
    });
  }
  const list = el("div", "campaign-list"); list.append(el("p", "loading-state", "Загружаем приглашения…")); panel.append(codeBox, list); root.replaceChildren(panel);
  async function loadList() {
    try {
      const items = await campaignApi.listInvitations(id); list.replaceChildren();
      for (const item of items) {
        const row = el("article", "member-row");
        row.append(el("strong", "", item.role === "gm" ? "Мастер" : "Игрок"));
        row.append(el("span", "", `${item.used_count}/${item.max_uses} · до ${new Date(item.expires_at).toLocaleString("ru-RU")}`));
        if (canRevoke && !item.revoked_at && item.used_count < item.max_uses && new Date(item.expires_at) > new Date()) {
          const revoke = el("button", "button button-secondary", "Отозвать"); revoke.type = "button";
          revoke.addEventListener("click", async () => { revoke.disabled = true; try { await campaignApi.revokeInvitation(item.id); await loadList(); } catch (error) { notice(panel, errorText(error), "error"); revoke.disabled = false; } });
          row.append(revoke);
        } else row.append(el("span", "campaign-status", item.revoked_at ? "Отозвано" : "Недействительно"));
        list.append(row);
      }
      if (!items.length) list.append(el("p", "lead", "Приглашений пока нет."));
    } catch (error) { list.replaceChildren(el("p", "notice-error", errorText(error))); }
  }
  await loadList();
}
function renderJoin() {
  const panel = card("Вступить в кампанию", "Введите 10-символьный код приглашения.");
  const form = el("form", "auth-form"); const code = field(form, "code", "Код приглашения", { maxLength: 12 });
  const submit = button("Вступить"); form.append(submit); panel.append(form); root.replaceChildren(panel);
  form.addEventListener("submit", async event => {
    event.preventDefault(); submit.disabled = true;
    try { const result = await campaignApi.redeemInvitation(code.value); const row = Array.isArray(result) ? result[0] : result; notice(panel, "Вы вступили в кампанию.", "success"); router.navigate(`/campaigns/${row.campaign_id}`); }
    catch (error) { notice(panel, rpcErrorMessage(error), "error"); }
    finally { submit.disabled = false; }
  });
}

function renderPasswordReset() {
  const panel = card("Задать новый пароль", "Придумайте новый пароль для своего аккаунта.");
  if (recoveryRedirectError) {
    notice(panel, "Ссылка восстановления недействительна или устарела. Запросите новое письмо.", "error");
    panel.append(link("/recover", "Запросить новую ссылку"));
    root.replaceChildren(panel);
    return;
  }
  if (!recoveryAccessToken) {
    notice(panel, "Ссылка восстановления не содержит действительного токена. Запросите новое письмо.", "error");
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
      router.navigate("/login");
    } catch (error) {
      if (error?.status === 400 || error?.status === 401 || error?.status === 403) {
        notice(panel, "Ссылка восстановления истекла или уже использована. Запросите новое письмо.", "error");
        recoveryAccessToken = null;
      } else {
        notice(panel, errorText(error), "error");
      }
    } finally {
      submit.disabled = false;
    }
  });
}

function renderRoute(route) {
  if (route.name === "reset-password") return renderPasswordReset();
  if (["login", "register", "recover"].includes(route.name)) {
    if (session.getSnapshot().authenticated && route.name !== "recover") return router.navigate("/");
    return renderAuth(route.name);
  }
  if (!session.getSnapshot().authenticated) return router.navigate("/login");
  if (route.name === "home") return renderHome();
  if (route.name === "profile") return renderProfile();
  if (route.name === "campaign-create") return renderCreateCampaign();
  if (route.name === "campaign-detail") return renderCampaignDetail(route.params.id);
  if (route.name === "campaign-members") return renderMembers(route.params.id);
  if (route.name === "campaign-invitations") return renderInvitations(route.params.id);
  if (route.name === "character-list") return renderCharacterList(route.params.id);
  if (route.name === "character-create") return renderCharacterEditor({ campaignId: route.params.id });
  if (route.name === "character-edit") return renderCharacterEditor({ characterId: route.params.id });
  if (route.name === "campaign-join") return renderJoin();
  const panel = card("Страница не найдена"); root.replaceChildren(panel);
}
const authApi = (() => {
  const http = createHttpClient({ baseUrl: config.supabaseUrl, apiKey: config.supabaseAnonKey, getAccessToken: () => session?.getAccessToken() || null });
  const api = createAuthApi(http);
  session = createSessionManager({ authApi: api, onChange: updateNavigation });
  profileApi = createProfileApi(http, session);
  campaignApi = createCampaignApi(http, session);
  characterApi = createCharacterApi(http, session);
  return api;
})();
const renderCharacterEditor = createCharacterEditorRenderer({ root, getRouter: () => router, session, campaignApi, characterApi });
const renderCharacterList = createCharacterListRenderer({ root, session, campaignApi, characterApi });
async function start() {
  if (!config.supabaseUrl || !config.supabaseAnonKey) { root.textContent = "Проверьте app/config.mjs."; return; }
  updateNavigation();
  // Сначала обрабатываем callback: старая сессия не должна вмешиваться
  // в одноразовый токен восстановления, полученный в URL.
  const recovery = parseRecoveryRedirect(globalThis.location.href);
  if (recovery.type !== "recovery") {
    try { await session.initialize(); } catch { /* Сессия сохраняется при временной сетевой ошибке. */ }
  }
  if (recovery.type === "recovery") {
    recoveryAccessToken = recovery.accessToken;
    recoveryRedirectError = recovery.error;
    if (recovery.code && !recovery.error) {
      try {
        const exchanged = await authApi.exchangeRecoveryCode(recovery.code);
        recoveryAccessToken = exchanged?.access_token || null;
      } catch {
        recoveryRedirectError = "Не удалось подтвердить ссылку восстановления. Запросите новое письмо в этом браузере.";
      }
    }
    globalThis.history.replaceState(null, "", globalThis.location.pathname);
    globalThis.location.hash = "/reset-password";
  }
  router = createHashRouter({ routes, onRoute: renderRoute }); router.current();
}
start().catch(() => { root.textContent = "Не удалось запустить приложение. Проверьте конфигурацию и обновите страницу."; });
