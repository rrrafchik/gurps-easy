import { checkCurrentSession, login, logout, register } from './auth/auth-api.js';
import {
  createCampaign,
  getCampaign,
  getCampaignMembers,
  listCampaigns,
  createInvitation,
  listInvitations,
  redeemCampaignInvitation,
  revokeInvitation,
  updateCampaign
} from './campaigns/campaigns-api.js';
import { redeemMasterActivation } from './campaigns/activation-api.js';
import { copyTextWithFallback, selectTextContents } from './ui/clipboard.js';
import { bindEvents } from './ui/events.js';
import { authErrorMessage, renderApp, renderConnectionStatus } from './ui/render.js';

const appElement = document.querySelector('#app');
const appState = {
  auth: {
    status: 'checking',
    view: 'login',
    username: '',
    password: '',
    pending: false,
    error: '',
    user: null
  },
  campaigns: {
    status: 'idle',
    items: [],
    canCreate: false,
    activationKnown: false,
    activation: { code: '', pending: false, error: '', message: '' },
    mode: 'list',
    selected: null,
    members: null,
    pending: false,
    error: '',
    name: '',
    description: '',
    invitations: { items: [], loading: false, pending: false, error: '', oneTime: null, copyMessage: '' },
    join: { code: '', pending: false, error: '', message: '' }
  },
  connection: { state: 'checking', message: 'Проверяем соединение…' }
};

const HEALTH_CHECK_INTERVAL_MS = 15_000;
let healthCheckRunning = false;

async function initialize() {
  if (!appElement) throw new Error('Не найден корневой элемент приложения #app.');

  bindEvents(appElement, handleAction, handleFieldChange);
  render();
  window.addEventListener('online', () => {
    void checkServerHealth();
    if (appState.auth.status === 'unavailable') void checkSession();
  });
  window.setInterval(() => void checkServerHealth(), HEALTH_CHECK_INTERVAL_MS);

  await Promise.all([checkServerHealth(), checkSession()]);
}

async function checkServerHealth() {
  if (healthCheckRunning) return;
  healthCheckRunning = true;
  appState.connection = { state: 'checking', message: 'Проверяем соединение…' };
  renderConnectionStatus(appState.connection);

  try {
    const response = await fetch('/api/health', { cache: 'no-store' });
    const health = await response.json();
    if (!response.ok || health.status !== 'ok' || health.server !== 'ok' || health.database !== 'ok') {
      appState.connection = {
        state: 'unavailable',
        message: health.database === 'unavailable'
          ? 'Сервер доступен, но база данных недоступна.'
          : 'Сервер недоступен.'
      };
    } else {
      appState.connection = { state: 'connected', message: 'Сервер и база данных доступны' };
    }
  } catch {
    appState.connection = {
      state: 'error',
      message: 'Ошибка соединения. Проверьте, запущено ли GURPS Easy.'
    };
  } finally {
    healthCheckRunning = false;
    renderConnectionStatus(appState.connection);
  }
}

async function checkSession() {
  if (appState.auth.pending) return;
  appState.auth.status = 'checking';
  appState.auth.error = '';
  render();

  try {
    const user = await checkCurrentSession();
    if (!user) {
      appState.auth.status = 'anonymous';
      appState.auth.user = null;
      appState.auth.view = 'login';
      appState.auth.password = '';
      render();
      return;
    }
    await enterWorkspace(user);
  } catch {
    appState.auth.status = 'unavailable';
    appState.auth.user = null;
    appState.auth.error = 'Не удалось проверить вход. Проверьте соединение и попробуйте ещё раз.';
    render();
  }
}

async function enterWorkspace(user) {
  appState.auth.status = 'authenticated';
  appState.auth.user = user;
  appState.auth.password = '';
  appState.auth.error = '';
  render();
  await loadCampaignList();
}

async function loadCampaignList() {
  const state = appState.campaigns;
  state.status = 'loading';
  state.error = '';
  render();
  try {
    const result = await listCampaigns();
    state.items = result.campaigns;
    state.canCreate = result.canCreate;
    state.activationKnown = true;
    state.status = 'ready';
  } catch (error) {
    if (!handleExpiredCampaignSession(error)) {
      state.status = 'error';
      state.error = campaignErrorMessage(error);
    }
  } finally {
    render();
  }
}

async function openCampaign(campaignId) {
  const state = appState.campaigns;
  state.invitations.oneTime = null;
  state.invitations.copyMessage = '';
  state.invitations.error = '';
  state.mode = 'detail';
  state.status = 'loading';
  state.error = '';
  state.selected = null;
  state.members = null;
  render();
  try {
    const [campaignResult, members] = await Promise.all([
      getCampaign(campaignId),
      getCampaignMembers(campaignId)
    ]);
    state.selected = campaignResult.campaign;
    state.members = members;
    state.name = campaignResult.campaign.name;
    state.description = campaignResult.campaign.description ?? '';
    state.status = 'ready';
    if (state.selected.role === 'master') await loadInvitations(campaignId);
  } catch (error) {
    if (!handleExpiredCampaignSession(error)) {
      state.status = 'error';
      state.error = campaignErrorMessage(error);
    }
  }
  render();
}

async function loadInvitations(campaignId) {
  const invitations = appState.campaigns.invitations;
  invitations.loading = true;
  invitations.error = '';
  render();
  try {
    invitations.items = (await listInvitations(campaignId)).invitations;
  } catch (error) {
    if (error?.status === 401) handleExpiredCampaignSession(error);
    else invitations.error = 'Не удалось загрузить приглашения. Попробуйте ещё раз.';
  } finally {
    invitations.loading = false;
    render();
  }
}

async function createCampaignInvitation() {
  const state = appState.campaigns;
  const invitations = state.invitations;
  if (invitations.pending || !state.selected) return;
  invitations.pending = true;
  invitations.error = '';
  invitations.copyMessage = '';
  render();
  try {
    const result = await createInvitation(state.selected.id);
    invitations.oneTime = result.invitation;
    invitations.items = (await listInvitations(state.selected.id)).invitations;
  } catch (error) {
    if (error?.status === 401) handleExpiredCampaignSession(error);
    else invitations.error = error?.status === 404
      ? 'Кампания не найдена или у вас нет прав мастера.'
      : 'Не удалось создать приглашение. Попробуйте ещё раз.';
  } finally {
    invitations.pending = false;
    render();
  }
}

async function revokeCampaignInvitation(invitationId) {
  const state = appState.campaigns;
  const invitations = state.invitations;
  if (invitations.pending || !state.selected) return;
  invitations.pending = true;
  invitations.error = '';
  render();
  try {
    await revokeInvitation(state.selected.id, invitationId);
    invitations.items = (await listInvitations(state.selected.id)).invitations;
  } catch (error) {
    if (error?.status === 401) handleExpiredCampaignSession(error);
    else invitations.error = 'Не удалось отозвать приглашение. Попробуйте ещё раз.';
  } finally {
    invitations.pending = false;
    render();
  }
}

async function submitCampaignJoin(form) {
  const join = appState.campaigns.join;
  if (join.pending) return;
  const code = String(new FormData(form).get('code') ?? '').trim();
  join.code = '';
  join.error = '';
  join.message = '';
  join.pending = true;
  render();
  try {
    const { campaign } = await redeemCampaignInvitation(code);
    join.message = 'Вы вступили в кампанию.';
    await loadCampaignList();
    await openCampaign(campaign.id);
  } catch (error) {
    if (error?.status === 401) handleExpiredCampaignSession(error);
    else if (error?.code === 'invalid_invitation_code') join.error = 'Код приглашения недействителен или больше не действует.';
    else if (error?.code === 'already_campaign_member') join.error = 'Вы уже состоите в этой кампании.';
    else if (error?.code === 'campaign_master_cannot_join') join.error = 'Мастер не может вступить игроком в собственную кампанию.';
    else if (error?.status === 403) join.error = 'Запрос не прошёл проверку источника. Обновите страницу.';
    else join.error = 'Не удалось вступить в кампанию. Попробуйте ещё раз.';
  } finally {
    join.pending = false;
    render();
  }
}

async function copyInvitationCode() {
  const code = appState.campaigns.invitations.oneTime?.code;
  if (!code) return;
  const copied = await copyTextWithFallback(code);
  appState.campaigns.invitations.copyMessage = copied
    ? 'Код скопирован.'
    : 'Не удалось скопировать автоматически. Код выделен — скопируйте его вручную.';
  render();
  if (!copied) selectTextContents(appElement?.querySelector('.invitation-code'));
}

function campaignErrorMessage(error) {
  if (error?.code === 'master_activation_required') {
    return 'Создание кампаний пока недоступно: нужна действующая активация мастера. Ваши кампании игрока доступны в списке.';
  }
  if (error?.status === 401) return 'Сеанс завершён. Обновите страницу и войдите снова.';
  if (error?.status === 403) return 'У вас нет прав для этого действия.';
  if (error?.status === 404) return 'Кампания не найдена или у вас нет к ней доступа.';
  if (error?.status === 400) return 'Проверьте название и описание кампании.';
  if (error?.kind === 'network_error' || error?.status === 0) return 'Не удалось связаться с сервером. Проверьте соединение и повторите попытку.';
  return 'Не удалось загрузить данные кампании. Попробуйте ещё раз позже.';
}

function handleExpiredCampaignSession(error) {
  if (error?.status !== 401) return false;
  appState.auth.status = 'anonymous';
  appState.auth.user = null;
  appState.auth.password = '';
  appState.auth.view = 'login';
  appState.campaigns = {
    status: 'idle', items: [], canCreate: false, activationKnown: false,
    activation: { code: '', pending: false, error: '', message: '' },
    mode: 'list', selected: null,
    members: null, pending: false, error: '', name: '', description: '',
    invitations: { items: [], loading: false, pending: false, error: '', oneTime: null, copyMessage: '' },
    join: { code: '', pending: false, error: '', message: '' }
  };
  return true;
}

function readCampaignForm(form) {
  const data = new FormData(form);
  appState.campaigns.name = String(data.get('name') ?? '');
  appState.campaigns.description = String(data.get('description') ?? '');
}

async function submitCampaign(action, form) {
  const state = appState.campaigns;
  if (state.pending) return;
  readCampaignForm(form);
  state.pending = true;
  state.error = '';
  render();
  try {
    if (action === 'create-campaign') {
      const { campaign } = await createCampaign({ name: state.name, description: state.description });
      state.mode = 'list';
      await loadCampaignList();
      await openCampaign(campaign.id);
      return;
    }
    const { campaign } = await updateCampaign(state.selected.id, {
      name: state.name,
      description: state.description
    });
    state.selected = campaign;
    state.items = state.items.map((item) => item.id === campaign.id ? campaign : item);
    state.error = '';
  } catch (error) {
    if (!handleExpiredCampaignSession(error)) state.error = campaignErrorMessage(error);
  } finally {
    state.pending = false;
    render();
  }
}

function render() {
  renderApp(appElement, appState);
}

function handleFieldChange(field, value) {
  if (field === 'username' || field === 'password') {
    appState.auth[field] = value;
    if (appState.auth.error) {
      appState.auth.error = '';
      const errorElement = appElement?.querySelector('[data-auth-error]');
      if (errorElement) errorElement.textContent = '';
    }
  }
  if (field === 'campaign-name') appState.campaigns.name = value;
  if (field === 'campaign-description') appState.campaigns.description = value;
  if (field === 'activation-code') appState.campaigns.activation.code = value;
  if (field === 'join-code') appState.campaigns.join.code = value;
}

function activationErrorMessage(error) {
  if (error?.code === 'master_activation_already_active') return 'Право мастера уже активно для этого аккаунта.';
  if (error?.code === 'invalid_activation_code') return 'Код активации недействителен или уже использован.';
  if (error?.status === 401) return 'Сеанс завершён. Войдите снова.';
  if (error?.status === 403) return 'Запрос не прошёл проверку источника. Обновите страницу и повторите попытку.';
  if (error?.status === 0) return 'Нет связи с сервером. Код не удалось проверить; попробуйте ещё раз.';
  return 'Не удалось активировать право мастера. Попробуйте позже.';
}

async function submitActivation(form) {
  const state = appState.campaigns;
  const activation = state.activation;
  if (activation.pending || state.canCreate) return;
  const formData = new FormData(form);
  const code = String(formData.get('code') ?? '').trim();
  activation.code = code;
  activation.pending = true;
  activation.error = '';
  activation.message = '';
  render();
  try {
    await redeemMasterActivation(code);
    activation.code = '';
    state.activationKnown = true;
    state.canCreate = true;
    activation.message = 'Право мастера активно. Создание кампаний доступно.';
    await loadCampaignList();
  } catch (error) {
    activation.code = '';
    if (error?.status === 401) {
      handleExpiredCampaignSession(error);
    } else if (error?.code === 'master_activation_already_active') {
      state.canCreate = true;
      state.activationKnown = true;
      activation.message = 'Право мастера уже активно для этого аккаунта.';
      await loadCampaignList();
    } else {
      activation.error = activationErrorMessage(error);
    }
  } finally {
    activation.pending = false;
    render();
  }
}

async function submitCredentials(action, form) {
  if (appState.auth.pending || !form) return;
  const formData = new FormData(form);
  appState.auth.username = String(formData.get('username') ?? '').trim();
  appState.auth.password = String(formData.get('password') ?? '');
  appState.auth.pending = true;
  appState.auth.error = '';
  render();

  try {
    const user = await (action === 'register'
      ? register({ username: appState.auth.username, password: appState.auth.password })
      : login({ username: appState.auth.username, password: appState.auth.password }));
    appState.auth.pending = false;
    await enterWorkspace(user);
  } catch (error) {
    appState.auth.pending = false;
    appState.auth.error = authErrorMessage(error, action);
    render();
  }
}

async function signOut() {
  if (appState.auth.pending || appState.campaigns.pending || appState.campaigns.activation.pending || appState.campaigns.invitations.pending || appState.campaigns.join.pending) return;
  appState.auth.pending = true;
  appState.auth.error = '';
  render();
  try {
    await logout();
    appState.auth.status = 'anonymous';
    appState.auth.user = null;
    appState.auth.password = '';
    appState.auth.view = 'login';
    appState.campaigns = {
      status: 'idle', items: [], canCreate: false, activationKnown: false,
      activation: { code: '', pending: false, error: '', message: '' },
      mode: 'list', selected: null,
      members: null, pending: false, error: '', name: '', description: '',
      invitations: { items: [], loading: false, pending: false, error: '', oneTime: null, copyMessage: '' },
      join: { code: '', pending: false, error: '', message: '' }
    };
  } catch {
    appState.auth.error = 'Не удалось завершить сеанс. Вы остались в системе; попробуйте ещё раз.';
  } finally {
    appState.auth.pending = false;
    render();
  }
}

function handleAction(action, context = {}) {
  if (action === 'login' || action === 'register') {
    void submitCredentials(action, context.form);
  } else if (action === 'show-login' || action === 'show-register') {
    if (appState.auth.pending) return;
    appState.auth.view = action === 'show-register' ? 'register' : 'login';
    appState.auth.error = '';
    render();
  } else if (action === 'retry-session') {
    void checkSession();
  } else if (action === 'logout') {
    void signOut();
  } else if (action === 'retry-campaigns') {
    if (appState.campaigns.pending) return;
    void loadCampaignList();
  } else if (action === 'open-campaign') {
    if (appState.campaigns.pending) return;
    void openCampaign(context.campaignId);
  } else if (action === 'back-campaigns') {
    if (appState.campaigns.pending) return;
    appState.campaigns.mode = 'list';
    appState.campaigns.status = 'ready';
    appState.campaigns.error = '';
    appState.campaigns.invitations.oneTime = null;
    appState.campaigns.invitations.copyMessage = '';
    render();
  } else if (action === 'new-campaign') {
    const state = appState.campaigns;
    if (state.pending) return;
    state.error = state.canCreate ? '' : 'Создание кампаний пока недоступно без активации мастера.';
    state.mode = state.canCreate ? 'create' : 'list';
    state.name = '';
    state.description = '';
    render();
  } else if (action === 'create-campaign' || action === 'save-campaign') {
    void submitCampaign(action, context.form);
  } else if (action === 'redeem-master-activation') {
    void submitActivation(context.form);
  } else if (action === 'create-invitation') {
    void createCampaignInvitation();
  } else if (action === 'revoke-invitation') {
    void revokeCampaignInvitation(context.invitationId);
  } else if (action === 'copy-invitation') {
    void copyInvitationCode();
  } else if (action === 'join-campaign') {
    void submitCampaignJoin(context.form);
  }
}

void initialize().catch(() => {
  if (!appElement) return;
  appState.auth.status = 'unavailable';
  appState.auth.error = 'Не удалось запустить приложение. Обновите страницу и попробуйте снова.';
  render();
});
