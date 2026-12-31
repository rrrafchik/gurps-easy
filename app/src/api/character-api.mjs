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

    async create({ campaignId, ownerId, name, concept = "", data = {}, idempotencyKey } = {}) {
      if (!campaignId || !ownerId || !idempotencyKey) throw new TypeError("Не указана кампания, владелец или ключ создания.");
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
      if (payload.data.perks.length > 0) {
        throw new TypeError("Начальные перки пока нельзя включить в создание персонажа: не определён и не проверяется стартовый бюджет CP.");
      }
      const result = firstRow(await run(() => http.post(
        "/rest/v1/rpc/create_character_idempotent",
        {
          p_campaign_id: campaignId, p_owner_id: ownerId, p_name: cleanName,
          p_concept: cleanConcept, p_data: payload.data, p_idempotency_key: idempotencyKey
        }
      )));
      if (!result?.character_id) throw new Error("Сервер не вернул идентификатор созданного персонажа.");
      return this.get(result.character_id);
    },

    async getCreationResult(idempotencyKey) {
      if (!idempotencyKey) throw new TypeError("Не указан ключ создания персонажа.");
      const result = firstRow(await run(() => http.post(
        "/rest/v1/rpc/get_character_creation_result",
        { p_idempotency_key: idempotencyKey }
      )));
      return typeof result === "string" ? result : result?.get_character_creation_result ?? null;
    },

    async getPointAccount(characterId) {
      if (!characterId) throw new TypeError("Не указан персонаж.");
      return run(() => http.post("/rest/v1/rpc/get_character_point_account", { p_character_id: characterId }));
    },

    async listPointLedger(characterId, limit = 50) {
      if (!characterId || !Number.isInteger(limit) || limit < 1 || limit > 100) {
        throw new TypeError("Некорректный запрос истории CP.");
      }
      const result = await run(() => http.post("/rest/v1/rpc/list_character_point_ledger", {
        p_character_id: characterId, p_limit: limit
      }));
      return Array.isArray(result) ? result : [];
    },

    async listTraitHistory(characterId, limit = 50) {
      if (!characterId || !Number.isInteger(limit) || limit < 1 || limit > 100) {
        throw new TypeError("Некорректный запрос истории преимуществ и недостатков.");
      }
      const result = await run(() => http.post("/rest/v1/rpc/list_character_trait_history", {
        p_character_id: characterId, p_limit: limit
      }));
      return Array.isArray(result) ? result : [];
    },

    async awardPoints(characterId, amount, description, idempotencyKey) {
      if (!characterId || !Number.isInteger(amount) || amount < 1 || amount > 1000 || !idempotencyKey) {
        throw new TypeError("Некорректное начисление очков.");
      }
      const clean = requiredText(description, "Причина начисления", 500);
      return run(() => http.post("/rest/v1/rpc/award_character_points", {
        p_character_id: characterId, p_amount: amount, p_description: clean, p_idempotency_key: idempotencyKey
      }));
    },

    async adjustAttribute(characterId, key, direction, idempotencyKey) {
      const keys = ["st", "dx", "iq", "ht"];
      if (!characterId || !keys.includes(key) || ![-1, 1].includes(direction) || !idempotencyKey) {
        throw new TypeError("Некорректная операция изменения базовой характеристики.");
      }
      return run(() => http.post("/rest/v1/rpc/adjust_character_attribute", {
        p_character_id: characterId, p_attribute: key, p_direction: direction, p_idempotency_key: idempotencyKey
      }));
    },

    async adjustSecondaryCharacteristic(characterId, key, direction, idempotencyKey) {
      const keys = ["hp", "fp", "will", "per", "basicSpeed", "basicMove"];
      if (!characterId || !keys.includes(key) || ![-1, 1].includes(direction) || !idempotencyKey) {
        throw new TypeError("Некорректная операция изменения вторичной характеристики.");
      }
      return run(() => http.post("/rest/v1/rpc/adjust_secondary_characteristic", {
        p_character_id: characterId, p_stat_key: key, p_direction: direction, p_idempotency_key: idempotencyKey
      }));
    },

    async adjustSkill(characterId, skillId, direction, difficulty, attribute, idempotencyKey) {
      const difficulties = ["easy", "average", "hard", "very_hard"];
      const attributes = ["st", "dx", "iq", "ht", "will", "per"];
      if (!characterId || typeof skillId !== "string" || !skillId.trim() || skillId.length > 100
        || ![-1, 1].includes(direction) || !difficulties.includes(difficulty)
        || !attributes.includes(attribute) || !idempotencyKey) {
        throw new TypeError("Некорректная операция изменения навыка.");
      }
      return run(() => http.post("/rest/v1/rpc/adjust_character_skill", {
        p_character_id: characterId, p_skill_id: skillId, p_direction: direction,
        p_difficulty: difficulty, p_attribute: attribute, p_idempotency_key: idempotencyKey
      }));
    },

    async purchaseGlobalPerk(characterId, libraryEntryId, selectedCost, idempotencyKey) {
      if (!characterId || !libraryEntryId || !Number.isInteger(selectedCost)
        || selectedCost < 1 || selectedCost > 1000 || !idempotencyKey) {
        throw new TypeError("Некорректная покупка перка.");
      }
      return run(() => http.post("/rest/v1/rpc/purchase_character_global_perk", {
        p_character_id: characterId, p_library_entry_id: libraryEntryId,
        p_selected_cost: selectedCost, p_idempotency_key: idempotencyKey
      }));
    },

    async adjustGlobalTrait(characterId, libraryEntryId, direction, idempotencyKey) {
      if (!characterId || !libraryEntryId || ![-1, 1].includes(direction) || !idempotencyKey) {
        throw new TypeError("Некорректная операция изменения черты из общей библиотеки.");
      }
      return run(() => http.post("/rest/v1/rpc/adjust_character_global_trait", {
        p_character_id: characterId, p_library_entry_id: libraryEntryId,
        p_direction: direction, p_idempotency_key: idempotencyKey
      }));
    },

    async adjustTrait(characterId, catalogTraitId, direction, idempotencyKey, modifierIds = []) {
      if (!characterId || !catalogTraitId || ![-1, 1].includes(direction) || !idempotencyKey
        || !Array.isArray(modifierIds) || modifierIds.length > 30
        || modifierIds.some(id => typeof id !== "string" || !id.trim())
        || new Set(modifierIds).size !== modifierIds.length) {
        throw new TypeError("Некорректная операция изменения преимущества или недостатка.");
      }
      return run(() => http.post("/rest/v1/rpc/adjust_character_trait_v2", {
        p_character_id: characterId, p_catalog_trait_id: catalogTraitId,
        p_direction: direction, p_modifier_ids: modifierIds,
        p_idempotency_key: idempotencyKey
      }));
    },

    async listCampaignNotifications(campaignId) {
      if (!campaignId) throw new TypeError("Не указана кампания.");
      const result = await run(() => http.post("/rest/v1/rpc/list_campaign_notifications", {
        p_campaign_id: campaignId
      }));
      return Array.isArray(result) ? result : [];
    },

    async markCampaignNotificationRead(notificationId) {
      if (!notificationId) throw new TypeError("Не указано уведомление.");
      return run(() => http.post("/rest/v1/rpc/mark_campaign_notification_read", {
        p_notification_id: notificationId
      }));
    },

    async updateVisibility(characterId, visibleSections) {
      if (!characterId) throw new TypeError("Не указан персонаж.");
      const keys = ["general", "attributes", "skills", "advantages", "disadvantages", "quirks", "perks", "combat", "equipment", "notes"];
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
