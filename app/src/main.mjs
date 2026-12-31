import config from "../config.mjs";
import { createHttpClient } from "./api/http-client.mjs";
import { createAuthApi } from "./api/auth-api.mjs";
import { createProfileApi } from "./api/profile-api.mjs";
import { createCampaignApi } from "./api/campaign-api.mjs";
import { createCharacterApi } from "./api/character-api.mjs";
import { createCharacterStateApi } from "./api/character-state-api.mjs";
import { createSessionApi } from "./api/session-api.mjs";
import { createLibraryApi } from "./api/library-api.mjs";
import { createSessionManager } from "./auth/session-manager.mjs";
import { createHashRouter } from "./core/router.mjs";
import { createCharacterEditorRenderer } from "./character/character-editor.mjs";
import { createCharacterListRenderer } from "./character/character-list.mjs";
import { createCampaignJoinRenderer } from "./campaign/campaign-join.mjs";
import { createCampaignHomeRenderer } from "./campaign/campaign-home.mjs";
import { createCampaignCreateRenderer } from "./campaign/campaign-create.mjs";
import { createProfileRenderer } from "./profile/profile-view.mjs";
import { createCampaignDetailRenderer } from "./campaign/campaign-detail.mjs";
import { createCampaignMaterialsRenderer } from "./campaign/campaign-materials.mjs";
import { createCampaignMembersRenderer } from "./campaign/campaign-members.mjs";
import { createCampaignInvitationsRenderer } from "./campaign/campaign-invitations.mjs";
import { createLibraryRenderer } from "./library/library-view.mjs";
import { createAuthViews } from "./auth/auth-views.mjs";
import { button, card, el, errorText, field, link, notice, selectField } from "./core/dom.mjs";
import { parseRecoveryRedirect } from "./auth/recovery-flow.mjs";

const root = document.querySelector("#main");
const nav = document.querySelector("#app-nav");
let router;
let session;
let profileApi;
let campaignApi;
let characterApi;
let characterStateApi;
let sessionApi;
let libraryApi;

const routes = [
  { path: "/", name: "home" }, { path: "/login", name: "login" },
  { path: "/register", name: "register" }, { path: "/recover", name: "recover" },
  { path: "/reset-password", name: "reset-password" },
  { path: "/profile", name: "profile" }, { path: "/library", name: "library" }, { path: "/campaigns/new", name: "campaign-create" },
  { path: "/campaigns/:id/materials", name: "campaign-materials" },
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
    ? [["/", "Кампании"], ["/library", "Библиотека"], ["/campaigns/new", "Создать"], ["/join", "Вступить"], ["/profile", "Профиль"]]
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
function renderRoute(route) {
  if (route.name === "reset-password") return authViews.renderPasswordReset();
  if (["login", "register", "recover"].includes(route.name)) {
    if (session.getSnapshot().authenticated && route.name !== "recover") return router.navigate("/");
    return authViews.renderAuth(route.name);
  }
  if (!session.getSnapshot().authenticated) return router.navigate("/login");
  if (route.name === "home") return renderHome();
  if (route.name === "profile") return renderProfile();
  if (route.name === "library") return renderLibrary();
  if (route.name === "campaign-create") return renderCreateCampaign();
  if (route.name === "campaign-detail") return renderCampaignDetail(route.params.id);
  if (route.name === "campaign-materials") return renderCampaignMaterials(route.params.id);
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
  characterStateApi = createCharacterStateApi(http, session);
  sessionApi = createSessionApi(http, session);
  libraryApi = createLibraryApi(http, session);
  return api;
})();
const renderCharacterEditor = createCharacterEditorRenderer({ root, getRouter: () => router, session, campaignApi, characterApi, characterStateApi, sessionApi, libraryApi });
const renderCharacterList = createCharacterListRenderer({ root, session, campaignApi, characterApi, characterStateApi });
const renderJoin = createCampaignJoinRenderer({ root, getRouter: () => router, campaignApi });
const renderHome = createCampaignHomeRenderer({ root, campaignApi });
const renderCreateCampaign = createCampaignCreateRenderer({ root, getRouter: () => router, campaignApi });
const renderProfile = createProfileRenderer({ root, session, profileApi });
const renderCampaignDetail = createCampaignDetailRenderer({ root, getRouter: () => router, campaignApi, sessionApi, characterApi });
const renderCampaignMaterials = createCampaignMaterialsRenderer({ root, campaignApi });
const renderLibrary = createLibraryRenderer({ root, libraryApi, session });
const renderMembers = createCampaignMembersRenderer({ root, campaignApi });
const renderInvitations = createCampaignInvitationsRenderer({ root, campaignApi });
const authViews = createAuthViews({ root, getRouter: () => router, session, authApi });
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
    let recoveryAccessToken = recovery.accessToken;
    if (recovery.code && !recovery.error) {
      try {
        const exchanged = await authApi.exchangeRecoveryCode(recovery.code);
        recoveryAccessToken = exchanged?.access_token || null;
      } catch {
        recovery.error = "Не удалось подтвердить ссылку восстановления. Запросите новое письмо в этом браузере.";
      }
    }
    authViews.setRecoveryContext({ accessToken: recoveryAccessToken, error: recovery.error });
    globalThis.history.replaceState(null, "", globalThis.location.pathname);
    globalThis.location.hash = "/reset-password";
  }
  router = createHashRouter({ routes, onRoute: renderRoute }); router.current();
}
start().catch(() => { root.textContent = "Не удалось запустить приложение. Проверьте конфигурацию и обновите страницу."; });
