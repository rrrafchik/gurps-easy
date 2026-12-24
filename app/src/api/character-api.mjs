import { emptyCharacterData, normalizeCharacterData, validateCharacterData } from "../character-data.mjs";
import { migrateCharacterData } from "../character/character-migrations.mjs";

function prepareCharacterData(data) {
  return migrateCharacterData(data ?? emptyCharacterData(), {
    normalize: normalizeCharacterData,
    validate: validateCharacterData
  });
}

function firstRow(value) {
  return Array.isArray(value) ? value[0] ?? null : value;
}

function requiredText(value, label, maxLength) {
  const clean = String(value ?? "").trim();
  if (!clean || clean.length > maxLength) {
    throw new TypeError(`${label}: от 1 до ${maxLength} символов.`);
  }
  return clean;
}

const SAFE_RETURN = "id,campaign_id,owner_id,visible_sections,version,created_at,updated_at";

export function createCharacterApi(http, session) {
  const run = request => session.requestWithAuth(request);

  return Object.freeze({
    async list(campaignId) {
      if (!campaignId) throw new TypeError("Не указана кампания.");
      const result = await run(() => http.post(
        "/rest/v1/rpc/list_campaign_characters",
        { p_campaign_id: campaignId }
      ));
      return Array.isArray(result) ? result : [];
    },

    async get(characterId) {
      if (!characterId) throw new TypeError("Не указан персонаж.");
      return run(() => http.post(
        "/rest/v1/rpc/get_character_sheet",
        { p_character_id: characterId }
      ));
    },

    async create({ campaignId, ownerId, name, concept = "", data = {} } = {}) {
      if (!campaignId || !ownerId) throw new TypeError("Не указана кампания или владелец персонажа.");
      const cleanName = requiredText(name, "Имя персонажа", 120);
      const cleanConcept = String(concept ?? "").trim();
      if (cleanConcept.length > 500) throw new TypeError("Концепция не должна превышать 500 символов.");
      const payload = {
        campaign_id: campaignId,
        owner_id: ownerId,
        name: cleanName,
        concept: cleanConcept,
        data: prepareCharacterData(data)
      };
      const inserted = firstRow(await run(() => http.post(
        `/rest/v1/characters?select=${SAFE_RETURN}`,
        payload,
        { headers: { Prefer: "return=representation" } }
      )));
      if (!inserted?.id) throw new Error("Сервер не вернул идентификатор созданного персонажа.");
      return this.get(inserted.id);
    },

    async getPointAccount(characterId) {
      if (!characterId) throw new TypeError("Не указан персонаж.");
      return run(() => http.post("/rest/v1/rpc/get_character_point_account", { p_character_id: characterId }));
    },

    async listAdvancementRequests(campaignId) {
      if (!campaignId) throw new TypeError("Не указана кампания.");
      const result = await run(() => http.post("/rest/v1/rpc/list_character_advancement_requests", { p_campaign_id: campaignId }));
      return Array.isArray(result) ? result : [];
    },

    async awardPoints(characterId, amount, description) {
      if (!characterId || !Number.isInteger(amount) || amount < 1 || amount > 1000) throw new TypeError("Некорректное начисление очков.");
      const clean = requiredText(description, "Причина начисления", 500);
      return run(() => http.post("/rest/v1/rpc/award_character_points", { p_character_id: characterId, p_amount: amount, p_description: clean }));
    },

    async requestAdvancement(characterId, category, cost, description) {
      if (!characterId || !Number.isInteger(cost) || cost < 1 || cost > 10000) throw new TypeError("Некорректная покупка.");
      const clean = requiredText(description, "Описание улучшения", 500);
      return run(() => http.post("/rest/v1/rpc/request_character_advancement", { p_character_id: characterId, p_category: category, p_cost: cost, p_description: clean }));
    },

    async purchaseSecondaryAdjustment(characterId, key, levels = 1) {
      if (!characterId || !["hp", "fp"].includes(key) || !Number.isInteger(levels) || levels < 1 || levels > 20) throw new TypeError("Некорректное улучшение HP/FP.");
      return run(() => http.post("/rest/v1/rpc/purchase_secondary_adjustment", { p_character_id: characterId, p_key: key, p_levels: levels }));
    },

    async reviewAdvancement(requestId, approve) {
      if (!requestId || typeof approve !== "boolean") throw new TypeError("Некорректное решение по заявке.");
      return run(() => http.post("/rest/v1/rpc/review_character_advancement", { p_request_id: requestId, p_approve: approve }));
    },

    async getAdvancementPolicy(campaignId) {
      if (!campaignId) throw new TypeError("Не указана кампания.");
      return run(() => http.post("/rest/v1/rpc/get_campaign_advancement_policy", { p_campaign_id: campaignId }));
    },

    async setAdvancementPolicy(campaignId, policies) {
      if (!campaignId || !policies || typeof policies !== "object" || Array.isArray(policies)) throw new TypeError("Некорректные настройки развития.");
      return run(() => http.post("/rest/v1/rpc/set_campaign_advancement_policy", { p_campaign_id: campaignId, p_policies: policies }));
    },

    async updateVisibility(characterId, visibleSections) {
      if (!characterId) throw new TypeError("Не указан персонаж.");
      const keys = ["general", "attributes", "skills", "advantages", "disadvantages", "combat", "equipment", "notes"];
      if (!visibleSections || typeof visibleSections !== "object" || Array.isArray(visibleSections)
        || keys.some(key => typeof visibleSections[key] !== "boolean")) {
        throw new TypeError("Укажите видимость всех разделов персонажа.");
      }
      const payload = Object.fromEntries(keys.map(key => [key, visibleSections[key]]));
      const rows = await run(() => http.patch(
        `/rest/v1/characters?id=eq.${encodeURIComponent(characterId)}&archived_at=is.null&select=id,visible_sections,version`,
        { visible_sections: payload },
        { headers: { Prefer: "return=representation" } }
      ));
      const updated = firstRow(rows);
      if (!updated) throw new Error("Не удалось обновить видимость разделов.");
      return updated;
    },

    async update(characterId, { name, concept, data, expectedVersion } = {}) {
      if (!characterId) throw new TypeError("Не указан персонаж.");
      if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
        throw new TypeError("Не указана корректная версия персонажа.");
      }
      const patch = {};
      if (name !== undefined) patch.name = requiredText(name, "Имя персонажа", 120);
      if (concept !== undefined) {
        patch.concept = String(concept ?? "").trim();
        if (patch.concept.length > 500) throw new TypeError("Концепция не должна превышать 500 символов.");
      }
      if (data !== undefined) patch.data = prepareCharacterData(data);
      if (!Object.keys(patch).length) throw new TypeError("Нет полей для сохранения.");

      const rows = await run(() => http.patch(
        `/rest/v1/characters?id=eq.${encodeURIComponent(characterId)}&version=eq.${expectedVersion}&archived_at=is.null&select=id,version`,
        patch,
        { headers: { Prefer: "return=representation" } }
      ));
      const updated = firstRow(rows);
      if (!updated) {
        const error = new Error("Персонаж уже изменён в другой вкладке или недоступен.");
        error.code = "CHARACTER_VERSION_CONFLICT";
        throw error;
      }
      return this.get(characterId);
    }
  });
}
