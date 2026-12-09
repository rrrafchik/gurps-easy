import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import {
  CampaignApiError,
  createInvitation,
  createCampaign,
  getCampaign,
  getCampaignMembers,
  listCampaigns,
  listInvitations,
  redeemCampaignInvitation,
  revokeInvitation,
  updateCampaign
} from '../src/campaigns/campaigns-api.js';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function response(status, payload) {
  return {
    status,
    ok: status >= 200 && status < 300,
    async json() { return payload; }
  };
}

describe('клиентский API кампаний', () => {
  it('использует same-origin маршруты приглашений и JSON для изменений', async () => {
    const calls = [];
    globalThis.fetch = async (...args) => {
      calls.push(args);
      return response(200, { invitations: [] });
    };
    await createInvitation(12);
    await listInvitations(12);
    await revokeInvitation(12, 4);
    await redeemCampaignInvitation('0042');

    assert.deepEqual(calls.map(([path, options]) => [path, options.method ?? 'GET']), [
      ['/api/campaigns/12/invitations', 'POST'],
      ['/api/campaigns/12/invitations', 'GET'],
      ['/api/campaigns/12/invitations/4/revoke', 'POST'],
      ['/api/campaign-invitations/redeem', 'POST']
    ]);
    assert.deepEqual(JSON.parse(calls[0][1].body), {});
    assert.deepEqual(JSON.parse(calls[2][1].body), {});
    assert.deepEqual(JSON.parse(calls[3][1].body), { code: '0042' });
    for (const [, options] of calls) {
      assert.equal(options.credentials, 'same-origin');
      assert.equal(options.cache, 'no-store');
    }
  });

  it('использует same-origin запросы для списка, кампании и участников', async () => {
    const calls = [];
    globalThis.fetch = async (...args) => {
      calls.push(args);
      return response(200, { campaigns: [], canCreate: false });
    };

    await listCampaigns();
    await getCampaign(12);
    await getCampaignMembers(12);
    assert.deepEqual(calls.map(([path]) => path), [
      '/api/campaigns', '/api/campaigns/12', '/api/campaigns/12/members'
    ]);
    for (const [, options] of calls) {
      assert.equal(options.credentials, 'same-origin');
      assert.equal(options.cache, 'no-store');
    }
  });

  it('отправляет JSON для создания и редактирования кампаний', async () => {
    const calls = [];
    globalThis.fetch = async (...args) => {
      calls.push(args);
      return response(201, { campaign: { id: 8 } });
    };
    const fields = { name: 'Кампания', description: 'Описание' };
    await createCampaign(fields);
    await updateCampaign(8, fields);

    assert.deepEqual(calls.map(([path, options]) => [path, options.method]), [
      ['/api/campaigns', 'POST'], ['/api/campaigns/8', 'PATCH']
    ]);
    for (const [, options] of calls) {
      assert.equal(options.credentials, 'same-origin');
      assert.equal(options.headers['Content-Type'], 'application/json');
      assert.deepEqual(JSON.parse(options.body), fields);
    }
  });

  it('возвращает типизированную безопасную ошибку для API и сети', async () => {
    globalThis.fetch = async () => response(403, {
      code: 'master_activation_required', error: 'internal detail'
    });
    await assert.rejects(createCampaign({ name: 'No' }), (error) => {
      assert.ok(error instanceof CampaignApiError);
      assert.equal(error.status, 403);
      assert.equal(error.code, 'master_activation_required');
      assert.equal(error.message.includes('internal detail'), false);
      return true;
    });

    globalThis.fetch = async () => { throw new Error('network internals'); };
    await assert.rejects(listCampaigns(), (error) => {
      assert.ok(error instanceof CampaignApiError);
      assert.equal(error.status, 0);
      assert.equal(error.message.includes('network internals'), false);
      return true;
    });
  });
});
