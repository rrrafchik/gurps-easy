import { validateCharacterData } from "../character-data.mjs";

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


export function createCharacterApi(http, session) {
  const run = request => session.requestWithAuth(request);

  return Object.freeze({
    async list(campaignId) {
      if (!campaignId) throw new TypeError("Не указана кампания.");
      return run(() => http.get(
        `/rest/v1/characters?campaign_id=eq.${encodeURIComponent(campaignId)}&archived_at=is.null&select=id,campaign_id,owner_id,name,concept,visible_sections,version,created_at,updated_at&order=updated_at.desc`
      ));
    },

    async get(characterId) {
      if (!characterId) throw new TypeError("Не указан персонаж.");
      return firstRow(await run(() => http.get(
        `/rest/v1/characters?id=eq.${encodeURIComponent(characterId)}&archived_at=is.null&select=id,campaign_id,owner_id,name,concept,data,visible_sections,version,created_at,updated_at`
      )));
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
        data: validateCharacterData(data)
      };
      return firstRow(await run(() => http.post(
        "/rest/v1/characters",
        payload,
        { headers: { Prefer: "return=representation" } }
      )));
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
        `/rest/v1/characters?id=eq.${encodeURIComponent(characterId)}&archived_at=is.null`,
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
      if (data !== undefined) patch.data = validateCharacterData(data);
      if (!Object.keys(patch).length) throw new TypeError("Нет полей для сохранения.");

      const rows = await run(() => http.patch(
        `/rest/v1/characters?id=eq.${encodeURIComponent(characterId)}&version=eq.${expectedVersion}&archived_at=is.null`,
        patch,
        { headers: { Prefer: "return=representation" } }
      ));
      const updated = firstRow(rows);
      if (!updated) {
        const error = new Error("Персонаж уже изменён в другой вкладке или недоступен.");
        error.code = "CHARACTER_VERSION_CONFLICT";
        throw error;
      }
      return updated;
    }
  });
}
