import config from "../config.mjs";
import { createHttpClient } from "./api/http-client.mjs";
import { createHashRouter } from "./core/router.mjs";

const root = document.querySelector("#main");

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

function renderConfigurationWarning() {
  root.innerHTML = `
    <section class="hero-card">
      <p class="eyebrow">Основа приложения · GE-015.2</p>
      <h1>Ваши кампании. Ваши правила.</h1>
      <p class="lead">GURPS Easy — рабочее пространство для подготовки и проведения кампаний GURPS 4th Edition.</p>
      <div class="notice notice-warning" role="status">
        <strong>Нужно подключить Supabase</strong>
        <p>Откройте <code>app/config.mjs</code> и укажите публичный URL проекта и publishable/anon key. Секретный service_role key сюда вставлять нельзя.</p>
      </div>
      <div class="feature-grid">
        <article class="feature-card"><span class="feature-number">01</span><h2>Кампании</h2><p>Общее пространство мастера и игроков.</p></article>
        <article class="feature-card"><span class="feature-number">02</span><h2>Персонажи</h2><p>Листы GURPS 4e с разделением по вкладкам.</p></article>
        <article class="feature-card"><span class="feature-number">03</span><h2>Правила</h2><p>Расчёты отдельно от интерфейса и данных.</p></article>
      </div>
    </section>
  `;
}

function renderRoute(route) {
  if (route.name === "home") {
    renderConfigurationWarning();
    return;
  }
  const labels = {
    login: "Вход",
    register: "Регистрация",
    recover: "Восстановление доступа",
    profile: "Профиль",
    "campaign-create": "Новая кампания",
    "campaign-detail": "Кампания",
    "campaign-members": "Участники",
    "campaign-invitations": "Приглашения",
    "not-found": "Страница не найдена"
  };
  const title = labels[route.name] || labels["not-found"];
  root.replaceChildren();
  const section = document.createElement("section");
  section.className = "hero-card compact-card";
  const eyebrow = document.createElement("p");
  eyebrow.className = "eyebrow";
  eyebrow.textContent = "GURPS Easy";
  const heading = document.createElement("h1");
  heading.textContent = title;
  const message = document.createElement("p");
  message.className = "lead";
  message.textContent = "Этот экран будет реализован в следующих этапах GE-015.";
  const link = document.createElement("a");
  link.className = "button button-secondary";
  link.href = "#/";
  link.textContent = "На главную";
  section.append(eyebrow, heading, message, link);
  root.append(section);
}

function start() {
  if (config.supabaseUrl && config.supabaseAnonKey) {
    // Создаём единый API-клиент. Auth lifecycle и запросы к доменным API
    // добавляются в GE-015.3/015.4.
    window.gurpsApi = createHttpClient({
      baseUrl: config.supabaseUrl,
      apiKey: config.supabaseAnonKey
    });
  }
  createHashRouter({ routes, onRoute: renderRoute }).current();
}

try {
  start();
} catch {
  root.textContent = "Не удалось запустить приложение. Проверьте конфигурацию и обновите страницу.";
}
