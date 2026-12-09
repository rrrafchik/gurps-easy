import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { loadCampaignState, saveCampaignState } from '../src/data/campaign-store.js';

const storageKey = 'gurps-easy:campaign-state';
const values = new Map();

Object.defineProperty(globalThis, 'window', {
  configurable: true,
  value: {
    localStorage: {
      getItem(key) {
        return values.has(key) ? values.get(key) : null;
      },
      setItem(key, value) {
        values.set(key, String(value));
      }
    }
  }
});

beforeEach(() => values.clear());

describe('хранилище кампании', () => {
  it('асинхронно возвращает пустое состояние, если сохранения нет', async () => {
    assert.deepEqual(await loadCampaignState(), { campaign: null, notice: '' });
  });

  it('сохраняет и загружает состояние кампании', async () => {
    const campaign = { name: 'Тестовая кампания' };

    await saveCampaignState(campaign);

    assert.equal(values.get(storageKey), JSON.stringify(campaign));
    assert.deepEqual(await loadCampaignState(), { campaign, notice: '' });
  });

  it('обрабатывает повреждённые данные, не удаляя их', async () => {
    const corruptedValue = '{невалидный json';
    values.set(storageKey, corruptedValue);
    const originalWarn = console.warn;
    console.warn = () => {};

    try {
      const result = await loadCampaignState();
      assert.equal(result.campaign, null);
      assert.match(result.notice, /повреждены/u);
      assert.equal(values.get(storageKey), corruptedValue);
    } finally {
      console.warn = originalWarn;
    }
  });

  it('отклоняет сохранение значения, которое не является объектом', async () => {
    await assert.rejects(saveCampaignState(null), TypeError);
  });
});
