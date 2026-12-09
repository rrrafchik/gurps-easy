import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { startServer } from '../server/index.js';
import { codeAttemptLimiter } from '../server/auth/code-attempt-limiter.js';

const FIXED_NOW = '2026-01-01T00:00:00.000Z';
let temporaryDirectory;
let databasePath;
let application;
let baseUrl;
let userSequence = 0;

async function openServer() {
  application = await startServer({ host: '127.0.0.1', port: 0, databasePath });
  baseUrl = `http://127.0.0.1:${application.port}`;
}

async function closeServer() {
  if (!application) return;
  await new Promise((resolve) => application.server.close(resolve));
  if (application.database.isOpen) application.database.close();
  application = undefined;
}

async function request(path, { method = 'GET', cookie, payload, origin = baseUrl } = {}) {
  const headers = { Host: new URL(baseUrl).host };
  if (origin) headers.Origin = origin;
  if (cookie) headers.Cookie = cookie;
  const options = { method, headers };
  if (payload !== undefined) {
    headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(payload);
  }
  return fetch(`${baseUrl}${path}`, options);
}

async function registerUser(prefix = 'invite-user') {
  userSequence += 1;
  const response = await request('/api/auth/register', {
    method: 'POST', payload: { username: `${prefix}-${userSequence}`, password: 'invitation-test-password' }
  });
  assert.equal(response.status, 201);
  const payload = await response.json();
  return {
    id: payload.user.id,
    cookie: response.headers.get('set-cookie').split(';', 1)[0]
  };
}

async function makeMaster(prefix = 'invite-master') {
  const user = await registerUser(prefix);
  application.database.prepare(`
    INSERT INTO master_activations (code_hash, redeemed_by_user_id, created_at, redeemed_at)
    VALUES (?, ?, ?, ?)
  `).run(`test-master-${user.id}`, user.id, FIXED_NOW, FIXED_NOW);
  const response = await request('/api/campaigns', {
    method: 'POST', cookie: user.cookie, payload: { name: `Кампания ${user.id}` }
  });
  assert.equal(response.status, 201);
  return { ...user, campaign: (await response.json()).campaign };
}

async function createInvite(master) {
  const response = await request(`/api/campaigns/${master.campaign.id}/invitations`, {
    method: 'POST', cookie: master.cookie, payload: {}
  });
  assert.equal(response.status, 201);
  return (await response.json()).invitation;
}

function insertInvite(master, code, { expiresAt = null, revokedAt = null } = {}) {
  const createdAt = '2026-01-01T00:00:00.000Z';
  const result = application.database.prepare(`
    INSERT INTO campaign_invite_codes (campaign_id, created_by_user_id, code_hash, created_at, expires_at, revoked_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    master.campaign.id,
    master.id,
    createHash('sha256').update(code).digest('hex'),
    createdAt,
    expiresAt,
    revokedAt
  );
  return Number(result.lastInsertRowid);
}

beforeEach(async () => {
  codeAttemptLimiter.reset();
  userSequence = 0;
  temporaryDirectory = mkdtempSync(join(tmpdir(), 'gurps-easy-invitations-'));
  databasePath = join(temporaryDirectory, 'database.sqlite');
  await openServer();
});

afterEach(async () => {
  await closeServer();
  if (temporaryDirectory) {
    rmSync(temporaryDirectory, { recursive: true, force: true });
    temporaryDirectory = undefined;
  }
});

describe('API приглашений кампании', () => {
  it('требует сессию и same-origin для создания приглашения', async () => {
    const master = await makeMaster();
    const anonymous = await request(`/api/campaigns/${master.campaign.id}/invitations`, {
      method: 'POST', payload: {}
    });
    assert.equal(anonymous.status, 401);
    const crossOrigin = await request(`/api/campaigns/${master.campaign.id}/invitations`, {
      method: 'POST', cookie: master.cookie, payload: {}, origin: 'https://attacker.example'
    });
    assert.equal(crossOrigin.status, 403);
    assert.equal((await crossOrigin.json()).code, 'same_origin_required');
  });

  it('создаёт приглашение с хешем в БД, возвращает исходный код только при создании и показывает безопасный список', async () => {
    const master = await makeMaster();
    const invitation = await createInvite(master);
    assert.match(invitation.code, /^\d{4}$/u);
    assert.equal(invitation.status, 'active');
    assert.equal(Date.parse(invitation.expiresAt) - Date.parse(invitation.createdAt), 7 * 24 * 60 * 60 * 1000);

    const stored = application.database.prepare('SELECT code_hash FROM campaign_invite_codes WHERE id = ?').get(invitation.id);
    assert.equal(stored.code_hash, createHash('sha256').update(invitation.code).digest('hex'));
    assert.notEqual(stored.code_hash, invitation.code);
    const listed = await request(`/api/campaigns/${master.campaign.id}/invitations`, { cookie: master.cookie });
    assert.equal(listed.status, 200);
    const text = JSON.stringify(await listed.json());
    assert.equal(text.includes(invitation.code), false);
    assert.equal(text.includes('code_hash'), false);
    assert.match(text, /active/u);
  });

  it('разрешает нескольким игрокам использовать код, обновляет участников и отклоняет повторное вступление', async () => {
    const master = await makeMaster();
    const invitation = await createInvite(master);
    const first = await registerUser('first-player');
    const second = await registerUser('second-player');
    for (const player of [first, second]) {
      const response = await request('/api/campaign-invitations/redeem', {
        method: 'POST', cookie: player.cookie, payload: { code: invitation.code }
      });
      assert.equal(response.status, 200);
      assert.equal((await response.json()).campaign.id, master.campaign.id);
    }
    const repeat = await request('/api/campaign-invitations/redeem', {
      method: 'POST', cookie: first.cookie, payload: { code: invitation.code }
    });
    assert.equal(repeat.status, 409);
    assert.equal((await repeat.json()).code, 'already_campaign_member');
    const members = await request(`/api/campaigns/${master.campaign.id}/members`, { cookie: master.cookie });
    assert.equal((await members.json()).members.length, 2);
  });

  it('одинаково отклоняет неверный, истёкший и отозванный код', async () => {
    const master = await makeMaster();
    insertInvite(master, '1111', { expiresAt: '2026-01-02T00:00:00.000Z' });
    insertInvite(master, '2222', { revokedAt: '2026-01-01T01:00:00.000Z' });
    const player = await registerUser();
    const errors = [];
    for (const code of ['not-a-real-code', '1111', '2222']) {
      const response = await request('/api/campaign-invitations/redeem', {
        method: 'POST', cookie: player.cookie, payload: { code }
      });
      errors.push({ status: response.status, body: await response.json() });
    }
    assert.deepEqual(errors[0], errors[1]);
    assert.deepEqual(errors[1], errors[2]);
    assert.equal(errors[0].body.code, 'invalid_invitation_code');
  });

  it('ограничивает создание, просмотр и отзыв мастером соответствующей кампании', async () => {
    const master = await makeMaster('owner-master');
    const otherMaster = await makeMaster('other-master');
    const invitation = await createInvite(master);
    const player = await registerUser('ordinary-player');
    for (const cookie of [player.cookie, otherMaster.cookie]) {
      assert.equal((await request(`/api/campaigns/${master.campaign.id}/invitations`, {
        method: 'POST', cookie, payload: {}
      })).status, 404);
      assert.equal((await request(`/api/campaigns/${master.campaign.id}/invitations`, { cookie })).status, 404);
      assert.equal((await request(`/api/campaigns/${master.campaign.id}/invitations/${invitation.id}/revoke`, {
        method: 'POST', cookie, payload: {}
      })).status, 404);
    }
  });

  it('не принимает ID пользователя из тела, запрещает мастеру вступить в свою кампанию и требует same-origin', async () => {
    const master = await makeMaster();
    const player = await registerUser('identity-player');
    const invite = await createInvite(master);
    const spoof = await request('/api/campaign-invitations/redeem', {
      method: 'POST', cookie: player.cookie, payload: { code: invite.code, user_id: master.id }
    });
    assert.equal(spoof.status, 400);
    assert.equal((await spoof.json()).code, 'invalid_request');

    const selfInvite = await createInvite(master);
    const selfJoin = await request('/api/campaign-invitations/redeem', {
      method: 'POST', cookie: master.cookie, payload: { code: selfInvite.code }
    });
    assert.equal(selfJoin.status, 409);
    assert.equal((await selfJoin.json()).code, 'campaign_master_cannot_join');

    const noOrigin = await request('/api/campaign-invitations/redeem', {
      method: 'POST', cookie: player.cookie, payload: { code: invite.code }, origin: null
    });
    assert.equal(noOrigin.status, 403);
    assert.equal((await noOrigin.json()).code, 'same_origin_required');

    const success = await request('/api/campaign-invitations/redeem', {
      method: 'POST', cookie: player.cookie, payload: { code: invite.code }
    });
    assert.equal(success.status, 200);
  });

  it('сериализует одновременные вступления и не создаёт дубли членства', async () => {
    const master = await makeMaster();
    const invite = await createInvite(master);
    const player = await registerUser('racing-player');
    const results = await Promise.all([
      request('/api/campaign-invitations/redeem', { method: 'POST', cookie: player.cookie, payload: { code: invite.code } }),
      request('/api/campaign-invitations/redeem', { method: 'POST', cookie: player.cookie, payload: { code: invite.code } })
    ]);
    assert.deepEqual(results.map((result) => result.status).sort(), [200, 409]);
    assert.equal(application.database.prepare(
      'SELECT COUNT(*) AS count FROM campaign_members WHERE campaign_id = ? AND user_id = ?'
    ).get(master.campaign.id, player.id).count, 1);
  });

  it('повторный отзыв идемпотентен и не удаляет уже вступивших игроков', async () => {
    const master = await makeMaster();
    const player = await registerUser('existing-player');
    const invite = await createInvite(master);
    const joined = await request('/api/campaign-invitations/redeem', {
      method: 'POST', cookie: player.cookie, payload: { code: invite.code }
    });
    assert.equal(joined.status, 200);
    const path = `/api/campaigns/${master.campaign.id}/invitations/${invite.id}/revoke`;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const revoked = await request(path, { method: 'POST', cookie: master.cookie, payload: {} });
      assert.equal(revoked.status, 200);
      assert.equal((await revoked.json()).invitation.status, 'revoked');
    }
    assert.equal(application.database.prepare('SELECT COUNT(*) AS count FROM campaign_members WHERE campaign_id = ?')
      .get(master.campaign.id).count, 1);
    const denied = await request('/api/campaign-invitations/redeem', {
      method: 'POST', cookie: player.cookie, payload: { code: invite.code }
    });
    assert.equal((await denied.json()).code, 'invalid_invitation_code');
  });

  it('не раскрывает ошибки SQLite', async () => {
    const master = await makeMaster();
    const originalConsoleError = console.error;
    console.error = () => {};
    try {
      application.database.exec('DROP TABLE campaign_invite_codes');
      const failed = await request('/api/campaigns/1/invitations', { cookie: master.cookie });
      assert.equal(failed.status, 500);
      const failedText = await failed.text();
      assert.equal(/sqlite|constraint|campaign_invite_codes/iu.test(failedText), false);
    } finally {
      console.error = originalConsoleError;
    }

  });

  it('сохраняет и позволяет использовать действующее приглашение после перезапуска', async () => {
    const master = await makeMaster();
    const invite = await createInvite(master);
    await closeServer();
    await openServer();
    const player = await registerUser('restart-player');
    const joined = await request('/api/campaign-invitations/redeem', {
      method: 'POST', cookie: player.cookie, payload: { code: invite.code }
    });
    assert.equal(joined.status, 200);
  });

  it('отклоняет старые длинные коды и ограничивает перебор четырёхзначных кодов', async () => {
    const player = await registerUser('short-code-limits');
    const responses = [];
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const response = await request('/api/campaign-invitations/redeem', {
        method: 'POST', cookie: player.cookie, payload: { code: '9999' }
      });
      responses.push({ status: response.status, body: await response.json() });
    }
    const oldCode = await request('/api/campaign-invitations/redeem', {
      method: 'POST', cookie: player.cookie, payload: { code: 'A'.repeat(43) }
    });
    assert.equal(oldCode.status, 400);
    assert.equal((await oldCode.json()).code, 'invalid_invitation_code');
    assert.equal(responses.every((result) => result.status === 400), true);
    assert.equal(responses.every((result) => result.body.code === 'invalid_invitation_code'), true);
  });
});
