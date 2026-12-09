import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { startServer } from '../server/index.js';

const NOW = '2026-01-01T00:00:00.000Z';
let temporaryDirectory;
let application;
let databasePath;
let baseUrl;

async function openApplication() {
  application = await startServer({ host: '127.0.0.1', port: 0, databasePath });
  baseUrl = `http://127.0.0.1:${application.port}`;
}

async function closeApplication() {
  if (!application) return;
  await new Promise((resolveClose) => application.server.close(resolveClose));
  if (application.database.isOpen) application.database.close();
  application = undefined;
}

async function request(path, { method = 'GET', cookie, payload } = {}) {
  const headers = { Origin: baseUrl };
  if (cookie) headers.Cookie = cookie;
  const options = { method, headers };
  if (payload !== undefined) {
    headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(payload);
  }
  return fetch(`${baseUrl}${path}`, options);
}

async function registerUser(username) {
  const response = await request('/api/auth/register', {
    method: 'POST',
    payload: { username, password: 'campaign-test-password' }
  });
  assert.equal(response.status, 201);
  const body = await response.json();
  const cookie = response.headers.get('set-cookie').split(';', 1)[0];
  return { id: body.user.id, username: body.user.username, cookie };
}

function activateMaster(userId, suffix = String(userId)) {
  application.database.prepare(`
    INSERT INTO master_activations (
      code_hash, redeemed_by_user_id, created_at, redeemed_at
    ) VALUES (?, ?, ?, ?)
  `).run(`test-activation-${suffix}`, userId, NOW, NOW);
}

async function createCampaign(cookie, payload = { name: 'Тестовая кампания' }) {
  return request('/api/campaigns', { method: 'POST', cookie, payload });
}

beforeEach(async () => {
  temporaryDirectory = mkdtempSync(join(tmpdir(), 'gurps-easy-campaigns-'));
  databasePath = join(temporaryDirectory, 'data', 'campaigns.sqlite');
  await openApplication();
});

afterEach(async () => {
  await closeApplication();
  if (temporaryDirectory) {
    rmSync(temporaryDirectory, { recursive: true, force: true });
    temporaryDirectory = undefined;
  }
});

describe('API кампаний', () => {
  it('требует действующую сессию для защищённых маршрутов', async () => {
    const list = await request('/api/campaigns');
    const create = await createCampaign(null);
    const detail = await request('/api/campaigns/1');
    const members = await request('/api/campaigns/1/members');
    for (const response of [list, create, detail, members]) {
      assert.equal(response.status, 401);
      assert.equal((await response.json()).code, 'authentication_required');
    }
  });

  it('не разрешает создание аккаунту без активации мастера и сохраняет доступ к списку', async () => {
    const player = await registerUser('regular-player');
    const denied = await createCampaign(player.cookie);
    assert.equal(denied.status, 403);
    assert.equal((await denied.json()).code, 'master_activation_required');

    const response = await request('/api/campaigns', { cookie: player.cookie });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { campaigns: [], canCreate: false });
  });

  it('не считает отозванную активацию действующей', async () => {
    const user = await registerUser('revoked-activation-user');
    application.database.prepare(`
      INSERT INTO master_activations (
        code_hash, redeemed_by_user_id, created_at, redeemed_at, revoked_at
      ) VALUES (?, ?, ?, ?, ?)
    `).run('revoked-test-activation', user.id, NOW, NOW, NOW);

    const response = await createCampaign(user.cookie);
    assert.equal(response.status, 403);
    assert.equal((await response.json()).code, 'master_activation_required');
    const list = await request('/api/campaigns', { cookie: user.cookie });
    assert.equal((await list.json()).canCreate, false);
  });

  it('создаёт кампанию от текущего мастера без добавления его в campaign_members', async () => {
    const master = await registerUser('activated-master');
    activateMaster(master.id);
    const created = await createCampaign(master.cookie, {
      name: 'Экспедиция', description: 'Пограничный мир'
    });
    assert.equal(created.status, 201);
    const { campaign } = await created.json();
    assert.equal(campaign.role, 'master');
    assert.equal(campaign.name, 'Экспедиция');
    assert.equal(campaign.description, 'Пограничный мир');
    assert.equal(Number(application.database.prepare('SELECT master_user_id FROM campaigns WHERE id = ?').get(campaign.id).master_user_id), master.id);
    assert.equal(application.database.prepare('SELECT COUNT(*) AS count FROM campaign_members WHERE campaign_id = ?').get(campaign.id).count, 0);

    const list = await request('/api/campaigns', { cookie: master.cookie });
    const listBody = await list.json();
    assert.equal(listBody.canCreate, true);
    assert.deepEqual(listBody.campaigns.map(({ id, role }) => ({ id, role })), [{ id: campaign.id, role: 'master' }]);
    const detail = await request(`/api/campaigns/${campaign.id}`, { cookie: master.cookie });
    assert.equal((await detail.json()).campaign.name, 'Экспедиция');
  });

  it('различает кампании мастера и игрока, запрещает игроку редактирование и скрывает чужие кампании', async () => {
    const master = await registerUser('owner-master');
    const player = await registerUser('campaign-player');
    const outsider = await registerUser('outsider-user');
    activateMaster(master.id);
    const created = await createCampaign(master.cookie, { name: 'Закрытый стол' });
    const campaign = (await created.json()).campaign;
    application.database.prepare(`
      INSERT INTO campaign_members (campaign_id, user_id, joined_at) VALUES (?, ?, ?)
    `).run(campaign.id, player.id, NOW);

    const playerList = await request('/api/campaigns', { cookie: player.cookie });
    assert.deepEqual((await playerList.json()).campaigns.map(({ id, role }) => ({ id, role })), [{ id: campaign.id, role: 'player' }]);
    const playerDetail = await request(`/api/campaigns/${campaign.id}`, { cookie: player.cookie });
    assert.equal((await playerDetail.json()).campaign.role, 'player');
    const edit = await request(`/api/campaigns/${campaign.id}`, {
      method: 'PATCH', cookie: player.cookie, payload: { name: 'Подмена' }
    });
    assert.equal(edit.status, 403);

    const hiddenDetail = await request(`/api/campaigns/${campaign.id}`, { cookie: outsider.cookie });
    const hiddenMembers = await request(`/api/campaigns/${campaign.id}/members`, { cookie: outsider.cookie });
    assert.equal(hiddenDetail.status, 404);
    assert.equal(hiddenMembers.status, 404);
  });

  it('показывает мастера и игроков без секретных полей', async () => {
    const master = await registerUser('member-list-master');
    const player = await registerUser('member-list-player');
    activateMaster(master.id);
    const created = await createCampaign(master.cookie);
    const campaign = (await created.json()).campaign;
    application.database.prepare(`
      INSERT INTO campaign_members (campaign_id, user_id, joined_at) VALUES (?, ?, ?)
    `).run(campaign.id, player.id, NOW);

    const response = await request(`/api/campaigns/${campaign.id}/members`, { cookie: master.cookie });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.deepEqual(body.master, { username: master.username, role: 'master' });
    assert.deepEqual(body.members, [{ userId: player.id, username: player.username, role: 'player', joinedAt: NOW }]);
    const payload = JSON.stringify(body);
    assert.equal(payload.includes('password_hash'), false);
    assert.equal(payload.includes('token_hash'), false);
    assert.equal(payload.includes('campaign-test-password'), false);
  });

  it('проверяет обязательное название, границы длины, неизвестные поля и некорректные ID', async () => {
    const master = await registerUser('validation-master');
    activateMaster(master.id);
    for (const payload of [
      { name: '' },
      { name: '   ' },
      { name: 'x'.repeat(101) },
      { name: 'OK', description: 'x'.repeat(5001) },
      { name: 'OK', user_id: master.id },
      { name: 'OK', master_user_id: master.id }
    ]) {
      const response = await createCampaign(master.cookie, payload);
      assert.equal(response.status, 400);
    }

    const created = await createCampaign(master.cookie, {
      name: 'x'.repeat(100), description: 'y'.repeat(5000)
    });
    assert.equal(created.status, 201);
    const campaign = (await created.json()).campaign;
    assert.equal(campaign.name.length, 100);
    assert.equal(campaign.description.length, 5000);

    const invalidPatch = await request(`/api/campaigns/${campaign.id}`, {
      method: 'PATCH', cookie: master.cookie, payload: { description: 17 }
    });
    const unknownPatch = await request(`/api/campaigns/${campaign.id}`, {
      method: 'PATCH', cookie: master.cookie, payload: { name: 'Other', role: 'player' }
    });
    const emptyNamePatch = await request(`/api/campaigns/${campaign.id}`, {
      method: 'PATCH', cookie: master.cookie, payload: { name: '   ' }
    });
    const longNamePatch = await request(`/api/campaigns/${campaign.id}`, {
      method: 'PATCH', cookie: master.cookie, payload: { name: 'x'.repeat(101) }
    });
    assert.equal(invalidPatch.status, 400);
    assert.equal(unknownPatch.status, 400);
    assert.equal(emptyNamePatch.status, 400);
    assert.equal(longNamePatch.status, 400);
    assert.equal((await request('/api/campaigns/0', { cookie: master.cookie })).status, 400);
    assert.equal((await request('/api/campaigns/not-an-id', { cookie: master.cookie })).status, 400);
  });

  it('редактирует название и описание и возвращает несколько кампаний в списке', async () => {
    const master = await registerUser('edit-master');
    activateMaster(master.id);
    const first = (await (await createCampaign(master.cookie, { name: 'Первая' })).json()).campaign;
    const second = (await (await createCampaign(master.cookie, { name: 'Вторая' })).json()).campaign;
    const patch = await request(`/api/campaigns/${first.id}`, {
      method: 'PATCH', cookie: master.cookie, payload: { name: 'Первая обновлённая', description: 'Новое описание' }
    });
    assert.equal(patch.status, 200);
    assert.equal((await patch.json()).campaign.description, 'Новое описание');
    const list = await request('/api/campaigns', { cookie: master.cookie });
    const names = (await list.json()).campaigns.map(({ name }) => name).sort();
    assert.deepEqual(names, ['Вторая', 'Первая обновлённая']);
    assert.ok(second.id > 0);
  });

  it('сохраняет кампании и сессии после закрытия и повторного открытия базы', async () => {
    const master = await registerUser('persistent-master');
    activateMaster(master.id);
    const created = await createCampaign(master.cookie, { name: 'Сохраняется' });
    assert.equal(created.status, 201);
    await closeApplication();
    await openApplication();

    const list = await request('/api/campaigns', { cookie: master.cookie });
    assert.equal(list.status, 200);
    const body = await list.json();
    assert.equal(body.campaigns.length, 1);
    assert.equal(body.campaigns[0].name, 'Сохраняется');
  });
});
