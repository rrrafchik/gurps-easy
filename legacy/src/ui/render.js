const AUTH_LOADING = `
  <section class="auth-card" aria-labelledby="auth-title">
    <p class="eyebrow">GURPS EASY</p>
    <h1 id="auth-title">Проверяем вход</h1>
    <p class="auth-description">Загружаем состояние вашей сессии…</p>
    <div class="auth-loader" role="status" aria-label="Загрузка"></div>
  </section>`;

const AUTH_UNAVAILABLE = `
  <section class="auth-card" aria-labelledby="auth-title">
    <p class="eyebrow">СОЕДИНЕНИЕ С СЕРВЕРОМ</p>
    <h1 id="auth-title">Не удалось проверить вход</h1>
    <p class="auth-description">Сервер пока недоступен. Ваши данные для входа не отправлялись.</p>
    <p class="auth-error" data-auth-error role="alert" aria-live="assertive"></p>
    <button class="primary-button" type="button" data-action="retry-session">Повторить проверку</button>
  </section>`;

export function authErrorMessage(error, action) {
  if (error?.kind === 'network') return 'Не удалось связаться с сервером. Проверьте соединение и попробуйте ещё раз.';
  if (error?.kind === 'invalid-response') return 'Сервер вернул некорректный ответ. Попробуйте позже.';
  if (error?.status === 401 && action === 'login') return 'Неверное имя пользователя или пароль.';
  if (error?.status === 409 && action === 'register') return 'Это имя пользователя уже занято. Выберите другое.';
  if (error?.status === 400 && action === 'register') return 'Проверьте имя пользователя и пароль для регистрации.';
  if (error?.status === 400 && action === 'login') return 'Введите имя пользователя и пароль для входа.';
  if (error?.status === 415) return 'Не удалось отправить данные формы. Обновите страницу и попробуйте снова.';
  if (error?.status === 413) return 'Данные превышают допустимый размер.';
  return 'Не удалось выполнить запрос. Попробуйте ещё раз позже.';
}

function authForm(view) {
  const registering = view === 'register';
  return `
  <section class="auth-card" aria-labelledby="auth-title">
    <div class="auth-heading">
      <p class="eyebrow">ЛИЧНЫЙ ДОСТУП</p>
      <h1 id="auth-title">${registering ? 'Создать аккаунт' : 'С возвращением'}</h1>
      <p class="auth-description">${registering ? 'Зарегистрируйтесь, чтобы продолжить.' : 'Войдите, чтобы открыть пространство кампании.'}</p>
    </div>
    <form class="auth-form" data-auth-form data-action="${registering ? 'register' : 'login'}">
      <label for="auth-username">Имя пользователя</label>
      <input id="auth-username" name="username" type="text" autocomplete="username" required data-auth-field="username">
      <label for="auth-password">Пароль</label>
      <div class="password-field">
        <input id="auth-password" name="password" type="password" autocomplete="${registering ? 'new-password' : 'current-password'}" required data-auth-field="password">
        <button class="password-toggle" type="button" data-action="toggle-password" aria-label="Показать пароль" aria-pressed="false">Показать</button>
      </div>
      <p class="auth-error" data-auth-error role="alert" aria-live="assertive"></p>
      <button class="primary-button" type="submit" data-submit-button>${registering ? 'Создать аккаунт' : 'Войти'}</button>
    </form>
    <p class="auth-switch">${registering ? 'Уже есть аккаунт?' : 'Впервые здесь?'}
      <button type="button" class="text-button" data-action="${registering ? 'show-login' : 'show-register'}">${registering ? 'Войти' : 'Создать аккаунт'}</button>
    </p>
  </section>`;
}

const WORKSPACE = `
  <section class="session-bar" aria-label="Сеанс пользователя">
    <p>Вы вошли как <strong data-username></strong></p>
    <button type="button" class="secondary-button" data-action="logout" data-logout-button>Выйти</button>
  </section>
  <p class="auth-error workspace-error" data-auth-error role="alert" aria-live="assertive"></p>
  <section class="welcome-card" aria-labelledby="welcome-title">
    <div class="welcome-copy">
      <p class="eyebrow">ПРОСТРАНСТВО КАМПАНИИ</p>
      <h1 id="welcome-title">Ваши истории<br>начинаются здесь.</h1>
      <p class="intro">Подготовьте место для кампании, заметок и общих приключений. Основа приложения готова к развитию.</p>
      <div class="status-line"><span class="status-dot" aria-hidden="true"></span><span id="app-status"></span></div>
    </div>
    <div class="welcome-art" aria-hidden="true">
      <div class="orbit orbit-one"></div><div class="orbit orbit-two"></div><div class="die">G</div>
      <span class="spark spark-one">✦</span><span class="spark spark-two">✧</span><span class="art-caption">ИСТОРИЯ ЖДЁТ</span>
    </div>
  </section>
  <section id="campaign-area" class="campaign-area" aria-label="Кампании"></section>`;

function node(tagName, className, text) {
  const element = document.createElement(tagName);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function actionButton(label, action, className = 'secondary-button') {
  const button = node('button', className, label);
  button.type = 'button';
  button.dataset.action = action;
  return button;
}

function campaignCard(campaign, disabled = false) {
  const card = node('button', 'campaign-card');
  card.type = 'button';
  card.dataset.action = 'open-campaign';
  card.dataset.campaignId = String(campaign.id);
  card.disabled = disabled;
  const title = node('strong', 'campaign-card-title', campaign.name);
  const meta = node('span', 'campaign-card-meta', campaign.role === 'master' ? 'Вы — мастер' : 'Вы — игрок');
  const description = node('span', 'campaign-card-description', campaign.description || 'Описание не добавлено.');
  card.append(title, meta, description);
  return card;
}

function renderMasterActivation(area, state) {
  const activation = state.activation;
  const panel = node('section', state.canCreate ? 'activation-panel is-active' : 'activation-panel');
  panel.setAttribute('aria-label', 'Право мастера');
  if (state.canCreate) {
    panel.append(node('strong', 'activation-status', 'Право мастера активно'));
    panel.append(node('p', 'campaign-hint', activation.message || 'Создание кампаний доступно.'));
  } else {
    panel.append(node('h3', '', 'Активация мастера'));
    panel.append(node('p', 'campaign-hint', 'Введите одноразовый код активации, полученный от владельца сервера. Это откроет возможность создавать кампании.'));
    const form = node('form', 'activation-form');
    form.dataset.action = 'redeem-master-activation';
    const label = node('label', '', 'Код активации');
    label.htmlFor = 'master-activation-code';
    const input = node('input', '');
    input.id = 'master-activation-code';
    input.type = 'text';
    input.name = 'code';
    input.required = true;
    input.maxLength = 4;
    input.inputMode = 'numeric';
    input.pattern = '[0-9]{4}';
    input.autocomplete = 'one-time-code';
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.value = activation.code;
    input.disabled = activation.pending;
    input.dataset.activationField = 'code';
    const submit = node('button', 'primary-button', activation.pending ? 'Проверяем код…' : 'Активировать право мастера');
    submit.type = 'submit';
    submit.disabled = activation.pending;
    form.append(label, input, submit);
    panel.append(form);
    if (activation.error) panel.append(node('p', 'campaign-error', activation.error));
  }
  area.append(panel);
}

function renderCampaignList(area, state) {
  const heading = node('div', 'campaign-heading');
  const title = node('div');
  title.append(node('p', 'eyebrow', 'ВАШИ ИСТОРИИ'), node('h2', '', 'Кампании'));
  heading.append(title);
  const createButton = actionButton('Создать кампанию', 'new-campaign', 'primary-button');
  createButton.disabled = !state.canCreate || state.pending || state.activation.pending;
  heading.append(createButton);
  area.append(heading);

  const join = node('section', 'invitation-panel join-panel');
  join.append(node('h3', '', 'Вступить в кампанию'));
  join.append(node('p', 'campaign-hint', 'Введите код приглашения, который передал мастер кампании.'));
  const joinForm = node('form', 'invitation-form');
  joinForm.dataset.action = 'join-campaign';
  const joinLabel = node('label', '', 'Код приглашения');
  joinLabel.htmlFor = 'campaign-invite-code';
  const joinInput = node('input', '');
  joinInput.id = 'campaign-invite-code';
  joinInput.name = 'code';
  joinInput.type = 'text';
  joinInput.required = true;
  joinInput.maxLength = 4;
  joinInput.inputMode = 'numeric';
  joinInput.pattern = '[0-9]{4}';
  joinInput.autocomplete = 'one-time-code';
  joinInput.autocomplete = 'off';
  joinInput.spellcheck = false;
  joinInput.value = state.join.code;
  joinInput.disabled = state.join.pending;
  joinInput.dataset.joinField = 'code';
  const joinButton = node('button', 'primary-button', state.join.pending ? 'Проверяем код…' : 'Вступить');
  joinButton.type = 'submit';
  joinButton.disabled = state.join.pending;
  joinForm.append(joinLabel, joinInput, joinButton);
  join.append(joinForm);
  if (state.join.error) join.append(node('p', 'campaign-error', state.join.error));
  if (state.join.message) join.append(node('p', 'invitation-success', state.join.message));
  area.append(join);

  if (state.activationKnown || state.canCreate) renderMasterActivation(area, state);
  if (state.error) area.append(node('p', 'campaign-error', state.error));
  if (state.status === 'loading') {
    area.append(node('p', 'campaign-message', 'Загружаем кампании…'));
    return;
  }
  if (state.status === 'error') {
    area.append(actionButton('Повторить загрузку', 'retry-campaigns'));
    return;
  }
  if (!state.items.length) {
    area.append(node('p', 'campaign-message', 'Пока нет доступных кампаний.'));
    return;
  }
  const list = node('div', 'campaign-list');
  state.items.forEach((campaign) => list.append(campaignCard(campaign, state.pending)));
  area.append(list);
}

function campaignField(labelText, name, value, multiline = false, disabled = false) {
  const wrapper = node('div', 'campaign-field');
  const id = `campaign-${name}`;
  const label = node('label', '', labelText);
  label.htmlFor = id;
  const field = node(multiline ? 'textarea' : 'input', '');
  field.id = id;
  field.name = name;
  field.value = value;
  field.dataset.campaignField = name === 'name' ? 'campaign-name' : 'campaign-description';
  field.required = name === 'name';
  field.disabled = disabled;
  if (name === 'name') field.maxLength = 100;
  if (multiline) field.maxLength = 5000;
  wrapper.append(label, field);
  return wrapper;
}

function renderCampaignForm(area, state, { edit = false } = {}) {
  const form = node('form', 'campaign-form');
  form.dataset.action = edit ? 'save-campaign' : 'create-campaign';
  form.append(campaignField('Название', 'name', state.name, false, state.pending));
  form.append(campaignField('Описание', 'description', state.description, true, state.pending));
  if (state.error) form.append(node('p', 'campaign-error', state.error));
  const actions = node('div', 'campaign-form-actions');
  const backButton = actionButton('Назад к списку', 'back-campaigns');
  backButton.disabled = state.pending;
  actions.append(backButton);
  const submit = node('button', 'primary-button', state.pending ? 'Сохраняем…' : edit ? 'Сохранить изменения' : 'Создать кампанию');
  submit.type = 'submit';
  submit.disabled = state.pending;
  actions.append(submit);
  form.append(actions);
  area.append(form);
}

function renderCampaignDetail(area, state) {
  const backButton = actionButton('← Все кампании', 'back-campaigns');
  backButton.disabled = state.pending || state.invitations.pending;
  area.append(backButton);
  if (state.status === 'loading') {
    area.append(node('p', 'campaign-message', 'Загружаем кампанию…'));
    return;
  }
  if (state.status === 'error' || !state.selected) {
    if (state.error) area.append(node('p', 'campaign-error', state.error));
    return;
  }
  const title = node('h2', 'campaign-detail-title', state.selected.name);
  const role = node('span', 'campaign-role', state.selected.role === 'master' ? 'Вы — мастер' : 'Вы — игрок');
  area.append(title, role);
  if (state.selected.role === 'master') {
    renderCampaignForm(area, state, { edit: true });
  } else {
    area.append(node('p', 'campaign-description', state.selected.description || 'Описание не добавлено.'));
  }
  if (state.error) area.append(node('p', 'campaign-error', state.error));
  const membersPanel = node('section', 'members-panel');
  membersPanel.append(node('h3', '', 'Участники'));
  if (state.members?.master) {
    const master = node('p', 'member-row');
    master.append(node('strong', '', state.members.master.username), node('span', '', 'Мастер'));
    membersPanel.append(master);
  }
  if (state.members?.members?.length) {
    state.members.members.forEach((member) => {
      const row = node('p', 'member-row');
      row.append(node('span', '', member.username), node('span', '', 'Игрок'));
      membersPanel.append(row);
    });
  } else {
    membersPanel.append(node('p', 'campaign-message', 'Игроков пока нет.'));
  }
  area.append(membersPanel);
  if (state.selected.role === 'master') renderInvitationsPanel(area, state);
}

function displayDate(value) {
  if (!value) return 'Без срока';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('ru-RU');
}

function renderInvitationsPanel(area, state) {
  const invitations = state.invitations;
  const panel = node('section', 'invitation-panel');
  panel.append(node('h3', '', 'Приглашения'));
  panel.append(node('p', 'campaign-hint', 'Один код можно использовать несколько раз в течение семи дней.'));
  const create = actionButton(invitations.pending ? 'Создаём код…' : 'Создать приглашение', 'create-invitation', 'primary-button');
  create.disabled = invitations.pending;
  panel.append(create);
  if (invitations.oneTime) {
    const notice = node('div', 'invitation-code-notice');
    notice.append(node('strong', '', 'Сохраните код сейчас: позже посмотреть его будет нельзя.'));
    notice.append(node('code', 'invitation-code', invitations.oneTime.code));
    const copy = actionButton('Скопировать код', 'copy-invitation');
    notice.append(copy);
    if (invitations.copyMessage) notice.append(node('p', 'campaign-hint', invitations.copyMessage));
    panel.append(notice);
  }
  if (invitations.error) panel.append(node('p', 'campaign-error', invitations.error));
  if (invitations.loading) {
    panel.append(node('p', 'campaign-message', 'Загружаем приглашения…'));
  } else if (!invitations.items.length) {
    panel.append(node('p', 'campaign-message', 'Приглашений пока нет.'));
  } else {
    const list = node('div', 'invitation-list');
    for (const invitation of invitations.items) {
      const row = node('article', 'invitation-row');
      const labels = { active: 'Активно', expired: 'Истекло', revoked: 'Отозвано' };
      row.append(node('strong', '', `Создано: ${displayDate(invitation.createdAt)}`));
      row.append(node('span', '', `Истекает: ${displayDate(invitation.expiresAt)}`));
      row.append(node('span', `invitation-status is-${invitation.status}`, labels[invitation.status] ?? 'Неизвестный статус'));
      if (invitation.revokedAt) row.append(node('span', '', `Отозвано: ${displayDate(invitation.revokedAt)}`));
      if (invitation.status === 'active') {
        const revoke = actionButton('Отозвать', 'revoke-invitation');
        revoke.dataset.invitationId = String(invitation.id);
        revoke.disabled = invitations.pending;
        row.append(revoke);
      }
      list.append(row);
    }
    panel.append(list);
  }
  area.append(panel);
}

function renderCampaignArea(appElement, state) {
  const area = appElement.querySelector('#campaign-area');
  if (!area) return;
  area.replaceChildren();
  if (state.status === 'idle') return;
  if (state.mode === 'create') {
    area.append(node('h2', 'campaign-detail-title', 'Новая кампания'));
    renderCampaignForm(area, state);
    return;
  }
  if (state.mode === 'detail') {
    renderCampaignDetail(area, state);
    return;
  }
  renderCampaignList(area, state);
}

function setMarkup(appElement, key, markup) {
  if (appElement.dataset.viewKey === key) return false;
  appElement.innerHTML = markup;
  appElement.dataset.viewKey = key;
  return true;
}

export function renderConnectionStatus(connection) {
  const connectionElement = document.querySelector('#connection-status');
  if (!connectionElement || !connection) return;
  connectionElement.classList.remove('is-checking', 'is-connected', 'is-unavailable', 'is-error');
  connectionElement.classList.add(`is-${connection.state}`);
  connectionElement.dataset.state = connection.state;
  const messageElement = connectionElement.querySelector('.connection-message');
  if (messageElement) messageElement.textContent = connection.message;
}

export function renderApp(appElement, state) {
  if (!appElement) return;
  const { auth } = state;
  const key = auth.status === 'authenticated' ? 'workspace' : `${auth.status}:${auth.view}`;
  const markup = auth.status === 'checking' ? AUTH_LOADING
    : auth.status === 'unavailable' ? AUTH_UNAVAILABLE
      : auth.status === 'authenticated' ? WORKSPACE
        : authForm(auth.view);
  setMarkup(appElement, key, markup);
  appElement.setAttribute('aria-busy', String(auth.pending || state.loading || auth.status === 'checking'));

  if (auth.status === 'anonymous') {
    const username = appElement.querySelector('[name="username"]');
    const password = appElement.querySelector('[name="password"]');
    if (username && document.activeElement !== username) username.value = auth.username;
    if (password && document.activeElement !== password) password.value = auth.password;
    appElement.querySelectorAll('input, button').forEach((control) => {
      if (control.dataset.action === 'show-login' || control.dataset.action === 'show-register') return;
      if (control.dataset.action === 'toggle-password') return;
      if (control.tagName === 'INPUT') {
        control.readOnly = auth.pending;
      } else {
        control.disabled = auth.pending;
      }
    });
    const submit = appElement.querySelector('[data-submit-button]');
    if (submit) submit.textContent = auth.pending ? 'Подождите…' : auth.view === 'register' ? 'Создать аккаунт' : 'Войти';
  }

  if (auth.status === 'unavailable' && !appElement.querySelector('[data-auth-error]')?.textContent) {
    const error = appElement.querySelector('[data-auth-error]');
    if (error) error.textContent = auth.error;
  }
  const errorElement = appElement.querySelector('[data-auth-error]');
  if (errorElement) errorElement.textContent = auth.error;

  if (auth.status === 'authenticated') {
    const usernameElement = appElement.querySelector('[data-username]');
    if (usernameElement) usernameElement.textContent = auth.user?.username ?? '';
    const logoutButton = appElement.querySelector('[data-logout-button]');
    if (logoutButton) {
      const requestPending = auth.pending || state.campaigns.pending || state.campaigns.activation.pending || state.campaigns.invitations.pending || state.campaigns.join.pending;
      logoutButton.disabled = requestPending;
      logoutButton.textContent = requestPending ? 'Подождите…' : 'Выйти';
    }
    const statusElement = appElement.querySelector('#app-status');
    const noticeElement = appElement.querySelector('#storage-notice');
    const retryButton = appElement.querySelector('#retry-button');
    if (statusElement) statusElement.textContent = state.loading
      ? 'Загружаем состояние кампании…'
      : state.error || (state.campaign ? 'Состояние кампании загружено.' : 'Кампания пока не создана. Можно начинать с чистого листа.');
    if (noticeElement) {
      noticeElement.textContent = state.notice;
      noticeElement.hidden = !state.notice;
    }
    if (retryButton) retryButton.hidden = !state.error;
    renderCampaignArea(appElement, state.campaigns);
  }

  renderConnectionStatus(state.connection);
}
