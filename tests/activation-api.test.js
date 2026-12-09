import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { ActivationApiError, redeemMasterActivation } from '../src/campaigns/activation-api.js';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('клиентский API активации мастера', () => {
  it('передаёт только код в same-origin запросе и не читает Web Storage', async () => {
    let captured;
    globalThis.fetch = async (...args) => {
      captured = args;
      return { ok: true, status: 200, async json() { return { active: true }; } };
    };
    const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: new Proxy({}, { get() { throw new Error('Web Storage must not be accessed'); } })
    });
    try {
      assert.deepEqual(await redeemMasterActivation('0042'), { active: true });
    } finally {
      if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
      else delete globalThis.window;
    }

    assert.equal(captured[0], '/api/master-activation/redeem');
    assert.equal(captured[1].method, 'POST');
    assert.equal(captured[1].credentials, 'same-origin');
    assert.deepEqual(JSON.parse(captured[1].body), { code: '0042' });
  });

  it('возвращает только безопасные ошибки API и сети', async () => {
    globalThis.fetch = async () => ({
      ok: false,
      status: 400,
      async json() { return { code: 'invalid_activation_code', error: 'internal details' }; }
    });
    await assert.rejects(redeemMasterActivation('wrong'), (error) => {
      assert.ok(error instanceof ActivationApiError);
      assert.equal(error.status, 400);
      assert.equal(error.code, 'invalid_activation_code');
      assert.equal(error.message.includes('internal details'), false);
      return true;
    });

    globalThis.fetch = async () => { throw new Error('network internals'); };
    await assert.rejects(redeemMasterActivation('0042'), (error) => {
      assert.equal(error.status, 0);
      assert.equal(error.message.includes('network internals'), false);
      return true;
    });
  });
});
