function firstRow(value) {
  return Array.isArray(value) ? value[0] ?? null : value;
}

function requireId(value, label) {
  if (typeof value !== "string" || !value.trim()) throw new TypeError(`Не указан ${label}.`);
  return encodeURIComponent(value);
}

export function createCampaignApi(http, session) {
  const run = request => session.requestWithAuth(request);
  const rpc = (name, body) => run(() => http.post(`/rest/v1/rpc/${name}`, body));

  return Object.freeze({
    async list({ includeArchived = false } = {}) {
      const archived = includeArchived ? "" : "&archived_at=is.null";
      return run(() => http.get(
        `/rest/v1/campaigns?select=id,owner_id,title,summary,description,status,created_at,updated_at,archived_at&order=updated_at.desc${archived}`
      ));
    },

    async create({ title, summary = "", description = "" } = {}) {
      const cleanTitle = String(title ?? "").trim();
      if (!cleanTitle || cleanTitle.length > 120) throw new TypeError("Название кампании должно содержать от 1 до 120 символов.");
      if (String(summary).length > 280) throw new TypeError("Краткое описание не должно превышать 280 символов.");
      if (String(description).length > 10000) throw new TypeError("Описание не должно превышать 10 000 символов.");
      return firstRow(await rpc("create_campaign", {
        p_title: cleanTitle,
        p_summary: String(summary).trim() || null,
        p_description: String(description).trim() || null
      }));
    },

    async get(campaignId) {
      const id = requireId(campaignId, "идентификатор кампании");
      const rows = await run(() => http.get(
        `/rest/v1/campaigns?id=eq.${id}&select=id,owner_id,title,summary,description,status,created_at,updated_at,archived_at`
      ));
      return firstRow(rows);
    },

    async hasPermission(campaignId, permission) {
      const id = requireId(campaignId, "идентификатор кампании");
      if (typeof permission !== "string" || !/^[a-z][a-z._]+$/.test(permission)) {
        throw new TypeError("Недопустимый код разрешения.");
      }
      return Boolean(firstRow(await rpc("has_campaign_permission", {
        p_campaign_id: decodeURIComponent(id),
        p_permission: permission
      })));
    },

    async update(campaignId, { title, summary, description } = {}) {
      const id = requireId(campaignId, "идентификатор кампании");
      const patch = {};
      if (title !== undefined) {
        patch.title = String(title).trim();
        if (!patch.title || patch.title.length > 120) throw new TypeError("Название кампании должно содержать от 1 до 120 символов.");
      }
      if (summary !== undefined) {
        patch.summary = String(summary).trim() || null;
        if (patch.summary?.length > 280) throw new TypeError("Краткое описание не должно превышать 280 символов.");
      }
      if (description !== undefined) {
        patch.description = String(description).trim() || null;
        if (patch.description?.length > 10000) throw new TypeError("Описание не должно превышать 10 000 символов.");
      }
      if (!Object.keys(patch).length) throw new TypeError("Нет полей для изменения.");
      return firstRow(await run(() => http.patch(
        `/rest/v1/campaigns?id=eq.${id}`, patch,
        { headers: { Prefer: "return=representation" } }
      )));
    },

    async archive(campaignId) {
      return rpc("archive_campaign", { p_campaign_id: requireId(campaignId, "идентификатор кампании").replaceAll("%2F", "/") });
    },

    async listTraitCatalog(campaignId) {
      if (!campaignId) throw new TypeError("Не указана кампания.");
      const result = await rpc("list_campaign_trait_catalog", { p_campaign_id: campaignId });
      return Array.isArray(result) ? result : [];
    },

    async saveTraitCatalogEntry(campaignId, {
      id = null, traitType, name, description = "", costMode = "fixed",
      baseCost, maxLevel = 1, source = "campaign custom", allowedModifiers = [],
      prerequisites = [], incompatibleTraitIds = []
    } = {}) {
      if (!campaignId || !["advantage", "disadvantage"].includes(traitType)
        || !["fixed", "per_level"].includes(costMode)
        || !Number.isInteger(baseCost) || baseCost < 1 || baseCost > 1000
        || !Number.isInteger(maxLevel) || maxLevel < 1 || maxLevel > 100
        || (costMode === "fixed" && maxLevel !== 1)) {
        throw new TypeError("Некорректная стоимость или тип черты.");
      }
      if (!Array.isArray(allowedModifiers) || allowedModifiers.length > 30
        || (traitType === "disadvantage" && allowedModifiers.length)) {
        throw new TypeError("Некорректный список модификаторов.");
      }
      const modifierIds = new Set();
      let limitationTotal = 0;
      let enhancementTotal = 0;
      const cleanModifiers = allowedModifiers.map(item => {
        if (!item || typeof item !== "object" || Array.isArray(item)) throw new TypeError("Некорректный модификатор.");
        const modifierId = String(item.id ?? "");
        const modifierName = String(item.name ?? "").trim();
        const kind = item.kind;
        const percent = item.percent;
        const modifierSource = String(item.source ?? "").trim();
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(modifierId)
          || modifierIds.has(modifierId) || !modifierName || modifierName.length > 100
          || !["enhancement", "limitation"].includes(kind) || !Number.isInteger(percent)
          || (kind === "enhancement" && (percent < 1 || percent > 1000))
          || (kind === "limitation" && (percent > -1 || percent < -80))
          || modifierSource.length > 300) {
          throw new TypeError("Проверьте название, тип, процент и источник каждого модификатора.");
        }
        modifierIds.add(modifierId);
        if (kind === "limitation") limitationTotal += percent;
        else enhancementTotal += percent;
        return { id: modifierId, name: modifierName, kind, percent, source: modifierSource };
      });
      if (limitationTotal < -80) throw new TypeError("Сумма limitations не может быть ниже −80%.");
      if (enhancementTotal > 1000) throw new TypeError("Сумма enhancements не может превышать +1000%.");
      if (!Array.isArray(prerequisites) || prerequisites.length > 30
        || !Array.isArray(incompatibleTraitIds) || incompatibleTraitIds.length > 30) {
        throw new TypeError("Некорректный список требований или несовместимостей.");
      }
      const prerequisiteIds = new Set();
      const cleanPrerequisites = prerequisites.map(item => {
        const traitId = String(item?.traitId ?? "");
        const minLevel = item?.minLevel;
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(traitId)
          || prerequisiteIds.has(traitId) || !Number.isInteger(minLevel) || minLevel < 1 || minLevel > 100) {
          throw new TypeError("Проверьте выбранные требования и минимальные уровни.");
        }
        prerequisiteIds.add(traitId);
        return { trait_id: traitId, min_level: minLevel };
      });
      const incompatibleIds = new Set();
      for (const traitId of incompatibleTraitIds) {
        if (typeof traitId !== "string"
          || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(traitId)
          || incompatibleIds.has(traitId)) {
          throw new TypeError("Проверьте список несовместимых черт.");
        }
        incompatibleIds.add(traitId);
      }
      if (cleanPrerequisites.some(item => incompatibleIds.has(item.trait_id) || (id && item.trait_id === id))
        || (id && incompatibleIds.has(id))) {
        throw new TypeError("Одна черта не может быть одновременно требованием и несовместимостью, а также не может ссылаться на себя.");
      }
      const cleanName = String(name ?? "").trim();
      if (!cleanName || cleanName.length > 120) throw new TypeError("Название черты: от 1 до 120 символов.");
      const cleanDescription = String(description ?? "");
      const cleanSource = String(source ?? "").trim();
      if (cleanDescription.length > 2000 || cleanSource.length > 300 || !cleanSource) {
        throw new TypeError("Описание или источник черты слишком длинный либо пустой.");
      }
      return rpc("save_campaign_trait_catalog_entry_v3", {
        p_campaign_id: campaignId, p_trait_id: id, p_trait_type: traitType,
        p_name: cleanName, p_description: cleanDescription, p_cost_mode: costMode,
        p_base_cost: baseCost, p_max_level: maxLevel, p_source: cleanSource,
        p_allowed_modifiers: cleanModifiers, p_prerequisites: cleanPrerequisites,
        p_incompatible_trait_ids: [...incompatibleIds]
      });
    },

    async archiveTraitCatalogEntry(campaignId, traitId) {
      if (!campaignId || !traitId) throw new TypeError("Не указана черта каталога.");
      return rpc("archive_campaign_trait_catalog_entry", {
        p_campaign_id: campaignId, p_trait_id: traitId
      });
    },

    async listMaterials(campaignId) {
      const id = requireId(campaignId, "идентификатор кампании");
      const rows = await rpc("list_campaign_materials", { p_campaign_id: decodeURIComponent(id) });
      return Array.isArray(rows) ? rows : [];
    },

    async saveMaterial(campaignId, { id = null, type, title, payload = {} } = {}) {
      requireId(campaignId, "идентификатор кампании");
      if (!["npc", "location", "note", "map"].includes(type)) throw new TypeError("Недопустимый тип материала.");
      const cleanTitle = String(title ?? "").trim();
      if (!cleanTitle || cleanTitle.length > 160) throw new TypeError("Название должно содержать от 1 до 160 символов.");
      if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new TypeError("Содержимое материала должно быть объектом.");
      const allowed = {
        npc: ["name","description","appearance","role","faction","location","gm_notes","secrets","stat_block","portrait_path"],
        location: ["name","description","region","gm_notes","secrets"],
        note: ["body","category","gm_notes"],
        map: ["description","region","gm_notes","storage_path"]
      }[type];
      if (Object.keys(payload).some(key => !allowed.includes(key))) throw new TypeError("Содержимое содержит неизвестные поля.");
      if (new TextEncoder().encode(JSON.stringify(payload)).length > 32768) throw new TypeError("Материал не должен превышать 32 КБ.");
      return rpc("save_campaign_material", {
        p_campaign_id: campaignId, p_material_id: id, p_type: type, p_title: cleanTitle, p_payload: payload
      });
    },

    async setMaterialVisibility(campaignId, materialId, visible, fields = []) {
      requireId(campaignId, "идентификатор кампании");
      requireId(materialId, "идентификатор материала");
      if (typeof visible !== "boolean" || !Array.isArray(fields) || fields.some(x => typeof x !== "string")) {
        throw new TypeError("Некорректные настройки видимости.");
      }
      return rpc("set_campaign_material_visibility", {
        p_campaign_id: campaignId, p_material_id: materialId, p_visible: visible, p_fields: fields
      });
    },

    async archiveMaterial(campaignId, materialId) {
      requireId(campaignId, "идентификатор кампании");
      requireId(materialId, "идентификатор материала");
      return rpc("archive_campaign_material", { p_campaign_id: campaignId, p_material_id: materialId });
    },

    async listMembers(campaignId) {
      const id = requireId(campaignId, "идентификатор кампании");
      const members = await run(() => http.get(
        `/rest/v1/campaign_members?campaign_id=eq.${id}&removed_at=is.null&select=campaign_id,user_id,role,joined_at,invited_by&order=joined_at.asc`
      ));
      if (!members?.length) return [];
      const userIds = [...new Set(members.map(member => member.user_id))];
      const inFilter = userIds.map(value => `"${value}"`).join(",");
      const profiles = await run(() => http.get(
        `/rest/v1/profiles?id=in.(${inFilter})&select=id,display_name,avatar_path`
      ));
      const byId = new Map((profiles || []).map(profile => [profile.id, profile]));
      return members.map(member => ({ ...member, profile: byId.get(member.user_id) || null }));
    },

    async changeMemberRole(campaignId, userId, role) {
      if (!["gm", "player"].includes(role)) throw new TypeError("Недопустимая роль участника.");
      return rpc("change_member_role", {
        p_campaign_id: campaignId, p_user_id: userId, p_role: role
      });
    },

    async removeMember(campaignId, userId) {
      return rpc("remove_campaign_member", { p_campaign_id: campaignId, p_user_id: userId });
    },

    async listInvitations(campaignId) {
      const id = requireId(campaignId, "идентификатор кампании");
      return run(() => http.get(
        `/rest/v1/campaign_invitations?campaign_id=eq.${id}&select=id,campaign_id,created_by,role,expires_at,max_uses,used_count,revoked_at,created_at&order=created_at.desc`
      ));
    },

    async createInvitation(campaignId, { role = "player", expiresIn = "7 days", maxUses = 1 } = {}) {
      if (!["gm", "player"].includes(role)) throw new TypeError("Недопустимая роль приглашения.");
      if (!Number.isInteger(maxUses) || maxUses < 1 || maxUses > 1000) throw new TypeError("Количество использований должно быть от 1 до 1000.");
      if (!["1 day", "7 days", "30 days"].includes(expiresIn)) throw new TypeError("Недопустимый срок действия приглашения.");
      return rpc("create_campaign_invitation", {
        p_campaign_id: campaignId, p_role: role, p_expires_in: expiresIn, p_max_uses: maxUses
      });
    },

    async revokeInvitation(invitationId) {
      return rpc("revoke_campaign_invitation", { p_invitation_id: invitationId });
    },

    async redeemInvitation(code) {
      const normalized = String(code ?? "").toUpperCase().replace(/[\s-]/g, "");
      if (!/^[23456789ABCDEFGHJKMNPQRSTVWXYZ]{10}$/.test(normalized)) {
        throw new TypeError("Введите код из 10 символов.");
      }
      return rpc("redeem_campaign_invitation", { p_code: normalized });
    }
  });
}
