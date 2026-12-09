const STORAGE_KEY = 'gurps-easy:campaign-state';

/**
 * Loads the campaign state asynchronously from the temporary localStorage store.
 * A malformed saved value is preserved for inspection and treated as an empty state.
 */
export async function loadCampaignState() {
  const serializedState = window.localStorage.getItem(STORAGE_KEY);

  if (serializedState === null) {
    return { campaign: null, notice: '' };
  }

  try {
    const state = JSON.parse(serializedState);
    if (!state || typeof state !== 'object' || Array.isArray(state)) {
      throw new TypeError('Ожидался объект состояния кампании.');
    }

    return { campaign: state, notice: '' };
  } catch (error) {
    console.warn('Сохранённое состояние кампании повреждено и не было загружено.', error);
    return {
      campaign: null,
      notice: 'Сохранённые данные кампании повреждены. Они оставлены в браузере, но не загружены.'
    };
  }
}

/** Saves a campaign state asynchronously to the temporary localStorage store. */
export async function saveCampaignState(campaign) {
  if (!campaign || typeof campaign !== 'object' || Array.isArray(campaign)) {
    throw new TypeError('Состояние кампании должно быть объектом.');
  }

  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(campaign));
}
