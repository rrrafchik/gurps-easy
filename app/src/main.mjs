import config from "../config.mjs";
import { createHttpClient } from "./api/http-client.mjs";
import { createAuthApi } from "./api/auth-api.mjs";
import { createProfileApi } from "./api/profile-api.mjs";
import { createCampaignApi } from "./api/campaign-api.mjs";
import { createCharacterApi } from "./api/character-api.mjs";
import { emptyCharacterData, normalizeCharacterData, validateCharacterData } from "./character-data.mjs";
import { areCharacterDataEqual, migrateCharacterData } from "./character/character-migrations.mjs";
import { calculateAttributePointCost, calculateSecondaryCharacteristics, calculateBasicDamage, calculateEncumbrance, summarizeEquipmentWeight } from "./rules/gurps4e-character.mjs";
import { createSessionManager } from "./auth/session-manager.mjs";
import { createHashRouter } from "./core/router.mjs";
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

function el(tag, className = "", text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
function link(path, label, className = "form-link") {
  const node = el("a", className, label); node.href = `#${path}`; return node;
}
function notice(container, message, kind = "info") {
  let region = container.querySelector(":scope > .form-feedback");
  if (!region) {
    region = el("div", "form-feedback");
    region.setAttribute("aria-live", "polite");
    region.setAttribute("aria-atomic", "true");
    container.prepend(region);
  }
  const node = el("p", `form-notice notice-${kind}`, message);
  node.setAttribute("role", kind === "error" ? "alert" : "status");
  region.replaceChildren(node);
}
function errorText(error) {
  if (error instanceof TypeError) return error.message;
  if (error?.code === "NETWORK_ERROR" || error?.code === "TIMEOUT") return "Нет связи с сервером. Повторите попытку.";
  if (error?.status === 401) return "Сессия истекла. Войдите снова.";
  if (error?.status === 403 || error?.code === "42501") return "Недостаточно прав для этого действия.";
  if (error?.status === 404 || error?.code === "P0002") return "Запись не найдена или недоступна.";
  if (error?.status === 429) return "Слишком много попыток. Подождите и повторите.";
  return "Не удалось выполнить действие. Проверьте данные и повторите попытку.";
}
function field(form, name, label, { type = "text", required = true, value = "", maxLength, rows } = {}) {
  const wrap = el("label", "form-field"); wrap.append(el("span", "", label));
  const input = rows ? el("textarea", "form-input") : el("input", "form-input");
  input.name = name; input.required = required; input.value = value;
  if (type !== "text" && !rows) input.type = type;
  if (maxLength) input.maxLength = maxLength;
  if (rows) { input.rows = rows; input.maxLength = maxLength || 10000; }
  wrap.append(input); form.append(wrap); return input;
}
function selectField(form, name, label, options) {
  const wrap = el("label", "form-field"); wrap.append(el("span", "", label));
  const select = el("select", "form-input"); select.name = name;
  for (const [value, text] of options) { const option = el("option", "", text); option.value = value; select.append(option); }
  wrap.append(select); form.append(wrap); return select;
}
function button(label, className = "button button-primary") {
  const b = el("button", className, label); b.type = "submit"; return b;
}
function card(title, description = "") {
  const node = el("section", "hero-card compact-card form-card");
  node.append(el("p", "eyebrow", "GURPS Easy"));
  node.append(el("h1", "", title));
  if (description) node.append(el("p", "lead", description));
  return node;
}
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

const CHARACTER_TABS = [
  ["general", "Общее"], ["attributes", "Характеристики"], ["skills", "Навыки"],
  ["advantages", "Преимущества"], ["disadvantages", "Недостатки"],
  ["combat", "Боевые параметры"], ["equipment", "Снаряжение"], ["notes", "Заметки"]
];
function renderCharacterList(id) {
  const panel = card("Персонажи кампании", "Листы персонажей участников этой кампании.");
  panel.append(link(`/campaigns/${id}`, "← К кампании"));
  const actions = el("div", "home-actions");
  actions.append(link(`/campaigns/${id}/characters/new`, "Создать персонажа", "button button-primary"));
  panel.append(actions);
  const list = el("div", "campaign-list");
  list.append(el("p", "loading-state", "Загружаем персонажей…"));
  panel.append(list); root.replaceChildren(panel);
  characterApi.list(id).then(async items => {
    list.replaceChildren();
    const currentUserId = session.getUser()?.id;
    const canManageAll = await campaignApi.hasPermission(id, "character.manage").catch(() => false);
    if (!items.length) {
      list.append(el("p", "lead", "В этой кампании пока нет персонажей."));
      return;
    }
    for (const item of items) {
      const row = el("article", "feature-card campaign-card");
      const canSeeIdentity = item.owner_id === currentUserId || canManageAll || item.visible_sections?.general !== false;
      row.append(
        el("h2", "", canSeeIdentity ? item.name : "Персонаж · личность скрыта"),
        el("p", "", canSeeIdentity ? (item.concept || "Концепция не указана") : "Общая информация скрыта владельцем")
      );
      row.append(el("span", "campaign-status", `Версия ${item.version}`));
      row.append(link(`/characters/${item.id}`, "Открыть лист", "button button-secondary"));
      list.append(row);
    }
  }).catch(error => list.replaceChildren(el("p", "notice-error", errorText(error))));
}
async function renderCharacterEditor({ campaignId = null, characterId = null } = {}) {
  const creating = !characterId;
  const panel = card(creating ? "Новый персонаж" : "Лист персонажа", "Вкладочный редактор персонажа GURPS 4e.");
  panel.append(link(creating ? `/campaigns/${campaignId}/characters` : "/",
    creating ? "← К персонажам" : "← Назад"));
  panel.append(el("p", "loading-state", "Подготавливаем лист…"));
  root.replaceChildren(panel);
  const user = session.getUser();
  let character = null;
  let campaign = null;
  let canEdit = creating;
  try {
    if (creating) {
      campaign = await campaignApi.get(campaignId);
      if (!campaign) throw new Error("Кампания не найдена или недоступна.");
      const allowed = await campaignApi.hasPermission(campaignId, "character.create");
      if (!allowed) throw new Error("У вас нет права создавать персонажей в этой кампании.");
    } else {
      character = await characterApi.get(characterId);
      if (!character) throw new Error("Персонаж не найден или недоступен.");
      campaignId = character.campaign_id;
      campaign = await campaignApi.get(campaignId);
      canEdit = character.owner_id === user.id
        || await campaignApi.hasPermission(campaignId, "character.manage");
    }
  } catch (error) {
    panel.querySelector(".loading-state").textContent = errorText(error);
    return;
  }
  panel.querySelector(".loading-state")?.remove();
  let migrationRequired = false;
  let initialData;
  try {
    initialData = creating ? emptyCharacterData() : migrateCharacterData(character.data, {
      normalize: normalizeCharacterData,
      validate: validateCharacterData
    });
    migrationRequired = !creating && !areCharacterDataEqual(initialData, character.data);
  } catch (error) {
    panel.append(el("p", "notice-error", errorText(error)));
    panel.append(el("p", "campaign-status", "Карточка не изменена. Обновите приложение или обратитесь к мастеру; исходные данные сохранены без изменений."));
    return;
  }
  const draft = structuredClone(initialData);
  let nameValue = character?.name || "";
  let conceptValue = character?.concept || "";
  let activeTab = "general";
  const visibilityKeys = CHARACTER_TABS.map(([key]) => key);
  let visibleSections = Object.fromEntries(visibilityKeys.map(key => [key, character?.visible_sections?.[key] !== false]));
  const canManageVisibility = !creating && character.owner_id === user.id;
  let dirty = false;
  let saving = false;
  const tabNav = el("div", "character-tabs");
  tabNav.setAttribute("role", "tablist");
  tabNav.setAttribute("aria-label", "Разделы листа персонажа");
  const content = el("section", "character-tab-panel");
  content.setAttribute("aria-live", "polite");
  const status = el("p", "character-save-status", migrationRequired && canEdit
    ? "Формат карточки подготовлен к обновлению · требуется сохранение"
    : "Все изменения сохранены");
  const save = el("button", "button button-primary", "Сохранить персонажа");
  save.type = "button";
  const footer = el("div", "character-editor-footer");
  footer.append(status);
  if (canEdit) footer.append(save);
  panel.append(tabNav, content, footer);
  const syncFields = () => {
    const name = content.querySelector('[name="characterName"]');
    const concept = content.querySelector('[name="characterConcept"]');
    if (name) nameValue = name.value;
    if (concept) conceptValue = concept.value;
    for (const node of content.querySelectorAll("[data-draft-path]")) {
      const path = node.dataset.draftPath.split(".");
      let target = draft;
      for (let i = 0; i < path.length - 1; i++) target = target[path[i]];
      const key = path[path.length - 1];
      if (node.dataset.valueType === "number") target[key] = Number(node.value);
      else if (node.dataset.valueType === "list") target[key] = linesToList(node.value);
      else target[key] = node.value;
    }
  };
  const makeInput = (parent, label, name, value, options = {}) => {
    const wrap = el("label", "form-field");
    wrap.append(el("span", "", label));
    const input = options.rows ? el("textarea", "form-input") : el("input", "form-input");
    input.name = name;
    if (options.rows) input.rows = options.rows;
    else input.type = options.type || "text";
    input.value = value ?? "";
    if (options.min !== undefined) input.min = String(options.min);
    if (options.max !== undefined) input.max = String(options.max);
    if (options.maxLength) input.maxLength = options.maxLength;
    input.addEventListener("input", () => { dirty = true; status.textContent = "Есть несохранённые изменения"; });
    wrap.append(input); parent.append(wrap); return input;
  };
  const renderTab = () => {
    syncFields();
    tabNav.replaceChildren();
    for (const [key, label] of CHARACTER_TABS) {
      const tab = el("button", key === activeTab ? "character-tab is-active" : "character-tab", label);
      tab.type = "button"; tab.id = `character-tab-${key}`;
      tab.setAttribute("role", "tab");
      tab.setAttribute("aria-selected", String(key === activeTab));
      tab.setAttribute("aria-controls", "character-tab-content");
      tab.addEventListener("click", () => { activeTab = key; renderTab(); });
      tabNav.append(tab);
    }
    content.replaceChildren();
    content.id = "character-tab-content";
    content.setAttribute("role", "tabpanel");
    content.setAttribute("aria-labelledby", `character-tab-${activeTab}`);
    const heading = CHARACTER_TABS.find(([key]) => key === activeTab)?.[1];
    content.append(el("h2", "character-section-title", heading));
    if (canManageVisibility) {
      const visibilityToggle = el("button", "button button-secondary character-visibility-toggle",
        visibleSections[activeTab] ? "Скрыть раздел от игроков" : "Открыть раздел для игроков");
      visibilityToggle.type = "button";
      visibilityToggle.setAttribute("aria-pressed", String(!visibleSections[activeTab]));
      visibilityToggle.addEventListener("click", async () => {
        const next = { ...visibleSections, [activeTab]: !visibleSections[activeTab] };
        visibilityToggle.disabled = true;
        try {
          const updated = await characterApi.updateVisibility(character.id, next);
          visibleSections = { ...next };
          character.visible_sections = updated.visible_sections || next;
          status.textContent = visibleSections[activeTab]
            ? "Раздел открыт для игроков"
            : "Раздел скрыт от игроков";
          renderTab();
        } catch (error) {
          notice(panel, errorText(error), "error");
          visibilityToggle.disabled = false;
        }
      });
      content.append(visibilityToggle);
    }
    if (!canEdit && !visibleSections[activeTab]) {
      content.append(el("p", "empty-state", "Владелец персонажа скрыл этот раздел."));
      return;
    }
    if (activeTab === "general") {
      makeInput(content, "Имя персонажа", "characterName", nameValue, { maxLength: 120 });
      makeInput(content, "Краткая концепция", "characterConcept", conceptValue, { maxLength: 500, rows: 2 });
      makeInput(content, "Возраст", "age", draft.background.age, { maxLength: 40 }).dataset.draftPath = "background.age";
      makeInput(content, "Внешность", "appearance", draft.background.appearance, { maxLength: 1000, rows: 3 }).dataset.draftPath = "background.appearance";
      makeInput(content, "Языки", "languages", draft.background.languages, { maxLength: 500, rows: 2 }).dataset.draftPath = "background.languages";
    } else if (activeTab === "attributes") {
      content.append(el("p", "lead", "Базовые характеристики GURPS 4e. Начальные значения указаны как 10; стоимость характеристик и производные показатели пересчитываются автоматически."));
      const attributeInputs = {};
      for (const [key, label] of [["st","СИЛ (ST)"],["dx","ЛОВ (DX)"],["iq","ИНТ (IQ)"],["ht","ЗДР (HT)"]]) {
        makeInput(content, label, key, draft.attributes[key], { type: "number" });
        const input = content.lastChild.querySelector("input");
        input.step = "1";
        input.dataset.draftPath = `attributes.${key}`;
        input.dataset.valueType = "number";
        attributeInputs[key] = input;
      }
      const derivedCard = el("section", "feature-card");
      derivedCard.append(el("h3", "", "Вторичные характеристики"));
      const derivedGrid = el("div", "character-derived-grid");
      derivedCard.append(derivedGrid);
      const cost = el("p", "lead");
      derivedCard.append(cost);
      const refreshDerived = () => {
        const values = Object.fromEntries(Object.entries(attributeInputs).map(([key, input]) => [key, Number(input.value)]));
        if (Object.values(values).some(value => !Number.isFinite(value) || !Number.isInteger(value))) {
          derivedGrid.replaceChildren(el("p", "notice-error", "Введите целые числовые значения всех четырёх характеристик."));
          cost.textContent = "";
          return;
        }
        try {
          const derived = calculateSecondaryCharacteristics(values);
          derivedGrid.replaceChildren();
          for (const [label, value, unit] of [
            ["HP", derived.hp, ""], ["Воля", derived.will, ""], ["Восприятие", derived.per, ""],
            ["FP", derived.fp, ""], ["Базовая скорость", derived.basicSpeed, ""],
            ["Базовое перемещение", derived.basicMove, ""], ["Уклонение", derived.dodge, ""],
            ["Basic Lift", derived.basicLift, " фунт."]
          ]) {
            const item = el("div", "derived-stat");
            item.append(el("span", "derived-stat-label", label), el("strong", "derived-stat-value", `${value}${unit}`));
            derivedGrid.append(item);
          }
          cost.textContent = `Стоимость базовых характеристик: ${calculateAttributePointCost(values)} оч.`;
        } catch {
          derivedGrid.replaceChildren(el("p", "notice-error", "Не удалось рассчитать характеристики."));
          cost.textContent = "";
        }
      };
      Object.values(attributeInputs).forEach(input => input.addEventListener("input", refreshDerived));
      refreshDerived();
    } else if (["skills", "advantages", "disadvantages", "equipment"].includes(activeTab)) {
      const config = {
        skills: { title: "Навыки", singular: "навык", description: "Записывайте название и произвольные заметки. Уровни и стоимость появятся после внедрения проверенных правил." },
        advantages: { title: "Преимущества", singular: "преимущество", description: "Пока фиксируем название и заметки; очковая стоимость здесь не рассчитывается." },
        disadvantages: { title: "Недостатки", singular: "недостаток", description: "Пока фиксируем название и заметки; очковая стоимость здесь не рассчитывается." },
        equipment: { title: "Снаряжение", singular: "предмет", description: "Укажите общую массу каждого предмета в фунтах. Если масса хотя бы одного предмета неизвестна, итоговая нагрузка не рассчитывается." }
      }[activeTab];
      const section = activeTab;
      content.append(el("p", "lead", config.description));
      const list = el("div", "character-entry-list");
      const editor = el("form", "auth-form character-entry-form");
      editor.hidden = true;
      const nameInput = field(editor, "entryName", "Название", { maxLength: 200 });
      const notesInput = field(editor, "entryNotes", "Заметки", { required: false, maxLength: 2000, rows: 3 });
      const weightInput = section === "equipment"
        ? field(editor, "entryWeight", "Общая масса предмета (фунты)", { type: "number", required: false })
        : null;
      if (weightInput) { weightInput.min = "0"; weightInput.step = "0.1"; }
      const carriedInput = section === "equipment" ? document.createElement("input") : null;
      if (carriedInput) {
        carriedInput.type = "checkbox";
        carriedInput.name = "entryCarried";
        carriedInput.checked = true;
        carriedInput.defaultChecked = true;
        carriedInput.disabled = !canEdit;
        const carriedLabel = el("label", "form-field");
        carriedLabel.append(carriedInput, el("span", "", "Персонаж несёт этот предмет"));
        editor.append(carriedLabel);
      }
      const submitEntry = button("Сохранить запись");
      const cancelEntry = el("button", "button button-secondary", "Отмена");
      cancelEntry.type = "button";
      editor.append(submitEntry, cancelEntry);
      let editingId = null;
      const newId = () => globalThis.crypto?.randomUUID?.()
        || `entry-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
      const renderEntries = () => {
        list.replaceChildren();
        if (!draft[section].length) list.append(el("p", "empty-state", "Пока записей нет."));
        for (const entry of draft[section]) {
          const row = el("article", "feature-card character-entry-card");
          const title = el("h3", "", entry.name);
          row.append(title);
          if (entry.notes) row.append(el("p", "", entry.notes));
          if (section === "equipment") {
            row.append(el("p", "campaign-status", entry.weight === undefined
              ? "Масса не указана"
              : `Масса: ${entry.weight} фунт.`));
            row.append(el("p", "campaign-status", entry.carried === false
              ? "На хранении · не влияет на нагрузку"
              : "Персонаж несёт · учитывается в нагрузке"));
          }
          if (canEdit) {
            const actions = el("div", "home-actions");
            const edit = el("button", "button button-secondary", "Изменить");
            edit.type = "button";
            edit.addEventListener("click", () => {
              editingId = entry.id;
              nameInput.value = entry.name;
              notesInput.value = entry.notes;
              if (weightInput) weightInput.value = entry.weight === undefined ? "" : String(entry.weight);
              if (carriedInput) carriedInput.checked = entry.carried !== false;
              submitEntry.textContent = "Сохранить изменения";
              editor.hidden = false;
              nameInput.focus();
            });
            const remove = el("button", "button button-secondary", "Удалить");
            remove.type = "button";
            remove.addEventListener("click", () => {
              if (!globalThis.confirm(`Удалить запись «${entry.name}»?`)) return;
              draft[section] = draft[section].filter(item => item.id !== entry.id);
              markDirty();
              renderEntries();
            });
            actions.append(edit, remove);
            row.append(actions);
          }
          list.append(row);
        }
      };
      const addEntry = el("button", "button button-primary", `Добавить ${config.singular}`);
      addEntry.type = "button";
      addEntry.addEventListener("click", () => {
        editingId = null;
        editor.reset();
        submitEntry.textContent = "Добавить запись";
        editor.hidden = false;
        nameInput.focus();
      });
      cancelEntry.addEventListener("click", () => {
        editor.hidden = true;
        editingId = null;
        editor.reset();
      });
      editor.addEventListener("submit", event => {
        event.preventDefault();
        const name = nameInput.value.trim();
        const notes = notesInput.value.trim();
        const weight = weightInput && weightInput.value.trim() !== "" ? Number(weightInput.value) : undefined;
        const carried = carriedInput ? carriedInput.checked : true;
        if (weightInput && weightInput.value.trim() !== "" && (!Number.isFinite(weight) || weight < 0)) {
          weightInput.setCustomValidity("Масса должна быть неотрицательным числом в фунтах.");
          weightInput.reportValidity();
          return;
        }
        if (weightInput) weightInput.setCustomValidity("");
        if (!name) { nameInput.setCustomValidity("Укажите название."); nameInput.reportValidity(); return; }
        nameInput.setCustomValidity("");
        if (editingId) {
          const target = draft[section].find(item => item.id === editingId);
          if (target) {
            target.name = name; target.notes = notes;
            if (weightInput) {
              if (weight === undefined) delete target.weight;
              else target.weight = weight;
              target.carried = carried;
            }
          }
        } else {
          const entry = { id: newId(), name, notes };
          if (weightInput && weight !== undefined) entry.weight = weight;
          if (carriedInput) entry.carried = carried;
          draft[section].push(entry);
        }
        markDirty();
        editor.hidden = true;
        editingId = null;
        editor.reset();
        renderEntries();
      });
      if (canEdit) content.append(addEntry, editor);
      content.append(list);
      renderEntries();
    } else if (activeTab === "combat") {
      content.append(el("p", "lead", "Базовые боевые показатели рассчитываются по GURPS 4e. Здесь отображаются значения до учёта оружия, брони, преимуществ и ситуационных модификаторов."));
      const grid = el("div", "character-derived-grid");
      try {
        const derived = calculateSecondaryCharacteristics(draft.attributes);
        const damage = calculateBasicDamage(draft.attributes.st);
        const equipment = summarizeEquipmentWeight(draft.equipment);
        for (const [label, value] of [
          ["Урон Thrust", damage.thrust],
          ["Урон Swing", damage.swing],
          ["Очки здоровья (HP)", derived.hp],
          ["Очки усталости (FP)", derived.fp],
          ["Базовая скорость", derived.basicSpeed],
          ["Базовое перемещение", derived.basicMove],
          ["Базовое уклонение", derived.dodge],
          ["Basic Lift", `${derived.basicLift} lb`],
          ["Масса на персонаже", equipment.isComplete ? `${equipment.totalWeight} lb` : `неполная · без массы у ${equipment.itemsWithoutWeight}`],
          ["Предметы на хранении", `${equipment.stowedItems} шт.`]
        ]) {
          const tile = el("article", "derived-stat");
          tile.append(el("span", "derived-stat-label", label), el("strong", "derived-stat-value", String(value)));
          grid.append(tile);
        }
      } catch {
        grid.append(el("p", "notice-error", "Не удалось рассчитать боевые показатели. Проверьте значения характеристик."));
      }
      content.append(grid);
      try {
        const derived = calculateSecondaryCharacteristics(draft.attributes);
        const equipment = summarizeEquipmentWeight(draft.equipment);
        if (equipment.isComplete) {
          const load = calculateEncumbrance({
            basicLift: derived.basicLift,
            carriedWeight: equipment.totalWeight,
            basicMove: derived.basicMove,
            dodge: derived.dodge
          });
          const loadNames = ["Без нагрузки", "Лёгкая", "Средняя", "Тяжёлая", "Очень тяжёлая"];
          const loadCard = el("article", "derived-stat");
          loadCard.append(
            el("span", "derived-stat-label", "Текущая нагрузка"),
            el("strong", "derived-stat-value", loadNames[load.level]),
            el("p", "campaign-status", `Перемещение: ${load.move} · Уклонение: ${load.dodge}${load.withinMaximum ? "" : " · превышен предел 10×BL"}`)
          );
          content.append(loadCard);
        } else {
          content.append(el("p", "campaign-status", `Нагрузка не рассчитана: у ${equipment.itemsWithoutWeight} переносимых предмет(ов) не указана масса. Заполните её в разделе «Снаряжение».`));
        }
      } catch {
        content.append(el("p", "notice-error", "Не удалось рассчитать нагрузку. Проверьте массу снаряжения."));
      }
      content.append(el("p", "campaign-status", "Масса указана в фунтах (lb). В нагрузку входят только предметы с отметкой «Персонаж несёт». Старые записи без отдельного признака считаются переносимыми для совместимости; неизвестная масса переносимого предмета блокирует итоговый расчёт."));
    } else if (activeTab === "notes") {
      makeInput(content, "Заметки игрока", "notes", draft.notes, { rows: 12, maxLength: 10000 });
      content.lastChild.querySelector("textarea").dataset.draftPath = "notes";
    }
    if (!canEdit) {
      for (const control of content.querySelectorAll("input, textarea")) control.readOnly = true;
    }
  };
  if (migrationRequired && canEdit) {
    dirty = true;
    notice(panel, "Формат старой карточки обновлён в памяти. Нажмите «Сохранить», чтобы закрепить обновление. До этого исходная запись в базе не меняется.", "info");
  }
  const markDirty = () => { dirty = true; status.textContent = "Есть несохранённые изменения"; };
  const onBeforeUnload = event => {
    if (!dirty) return;
    event.preventDefault();
    event.returnValue = "";
  };
  const onEditorNavigation = event => {
    const anchor = event.target.closest?.('a[href^="#"]');
    if (!anchor) return;
    if (!dirty) {
      globalThis.removeEventListener("beforeunload", onBeforeUnload);
      return;
    }
    if (!globalThis.confirm("Есть несохранённые изменения. Покинуть лист без сохранения?")) {
      event.preventDefault();
      event.stopPropagation();
    } else {
      dirty = false;
      globalThis.removeEventListener("beforeunload", onBeforeUnload);
    }
  };
  panel.addEventListener("input", markDirty);
  panel.addEventListener("click", onEditorNavigation, true);
  globalThis.addEventListener("beforeunload", onBeforeUnload);
  if (!canEdit && !creating) {
    const refreshVisibility = async () => {
      try {
        const latest = await characterApi.get(character.id);
        if (!latest?.visible_sections) return;
        const changed = visibilityKeys.some(key =>
          (latest.visible_sections[key] !== false) !== visibleSections[key]
        );
        if (changed) {
          visibleSections = Object.fromEntries(visibilityKeys.map(key => [
            key, latest.visible_sections[key] !== false
          ]));
          renderTab();
        }
      } catch {
        // Временная ошибка обновления не должна ломать режим просмотра.
      }
    };
    const visibilityPoll = globalThis.setInterval(refreshVisibility, 3000);
    const stopVisibilityPoll = () => {
      globalThis.clearInterval(visibilityPoll);
      globalThis.removeEventListener("hashchange", stopVisibilityPoll);
    };
    globalThis.addEventListener("hashchange", stopVisibilityPoll, { once: true });
  }
  if (!canEdit) {
    status.textContent = "Режим просмотра · редактировать может владелец, мастер или владелец кампании";
  }
  if (canEdit) save.addEventListener("click", async () => {
    syncFields();
    if (!nameValue.trim()) {
      notice(panel, "Укажите имя персонажа.", "error");
      activeTab = "general"; renderTab(); return;
    }
    if (saving) return;
    saving = true; save.disabled = true; status.textContent = "Сохраняем…";
    try {
      if (creating) {
        character = await characterApi.create({
          campaignId, ownerId: user.id, name: nameValue, concept: conceptValue, data: draft
        });
        dirty = false;
        globalThis.removeEventListener("beforeunload", onBeforeUnload);
        router.navigate(`/characters/${character.id}`);
      } else {
        character = await characterApi.update(character.id, {
          name: nameValue, concept: conceptValue, data: draft, expectedVersion: character.version
        });
        dirty = false;
        status.textContent = `Сохранено · версия ${character.version}`;
        notice(panel, "Персонаж сохранён.", "success");
      }
    } catch (error) {
      if (error.code === "CHARACTER_VERSION_CONFLICT") {
        status.textContent = "Конфликт сохранения";
        notice(panel, "Этот персонаж изменили в другом окне. Ваши данные сохранены в редакторе; обновите страницу и сравните изменения перед повторным сохранением.", "error");
      } else {
        status.textContent = "Не удалось сохранить";
        notice(panel, errorText(error), "error");
      }
    } finally {
      saving = false; save.disabled = false;
    }
  });
  renderTab();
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
