import { validateCharacterState } from "../state/character-state.mjs";

function fromRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    characterId: row.character_id,
    currentHp: row.current_hp,
    currentFp: row.current_fp,
    bodyState: row.body_state,
    conditions: row.conditions,
    version: row.version,
    updatedAt: row.updated_at
  };
}

export function createCharacterStateApi(http, session) {
  const run = request => session.requestWithAuth(request);
  return Object.freeze({
    async listCampaign(campaignId) {
      if (!campaignId) throw new TypeError("Не указана кампания.");
      const rows = await run(() => http.post("/rest/v1/rpc/list_campaign_character_states", { p_campaign_id: campaignId }));
      return Array.isArray(rows) ? rows : [];
    },

    async get(characterId) {
      if (!characterId) throw new TypeError("Не указан персонаж.");
      const row = await run(() => http.post("/rest/v1/rpc/get_character_state", { p_character_id: characterId }));
      return fromRow(row);
    },

    async update(characterId, state, expectedVersion) {
      if (!characterId) throw new TypeError("Не указан персонаж.");
      if (!Number.isInteger(expectedVersion) || expectedVersion < 1) throw new TypeError("Не указана корректная версия состояния.");
      const valid = validateCharacterState(state);
      const row = await run(() => http.post("/rest/v1/rpc/update_character_state", {
        p_character_id: characterId,
        p_expected_version: expectedVersion,
        p_current_hp: valid.currentHp,
        p_current_fp: valid.currentFp,
        p_body_state: valid.bodyState,
        p_conditions: valid.conditions
      }));
      if (!row) {
        const error = new Error("Состояние изменено в другой вкладке или недоступно.");
        error.code = "CHARACTER_STATE_VERSION_CONFLICT";
        throw error;
      }
      return fromRow(row);
    }
  });
}
