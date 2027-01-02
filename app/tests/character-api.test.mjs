import test from "node:test";
import assert from "node:assert/strict";
import { createCharacterApi } from "../src/api/character-api.mjs";
import { emptyCharacterData } from "../src/character-data.mjs";

function harness() {
  const calls = [];
  const sheet = {
    id: "ch1", campaign_id: "c1", owner_id: "u1", name: "Элара",
    concept: "Следопыт", data: emptyCharacterData(),
    visible_sections: {
      general: true, attributes: true, skills: true, advantages: true,
      disadvantages: true, quirks: true, perks: true, combat: true, equipment: true, notes: true
    }, version: 1
  };
  const http = {
    get: async path => { calls.push(["GET", path]); return []; },
    post: async (path, body, options) => {
      calls.push(["POST", path, body, options]);
      if (path.includes("list_campaign_characters")) return [sheet];
      if (path.includes("create_character_idempotent")) return { character_id: "ch1", replayed: false };
      if (path.includes("get_character_creation_status")) return { operation_found: true, character_id: "ch1", character_exists: true };
      if (path.includes("get_character_sheet")) return sheet;
      if (path.includes("get_character_point_account")) return { earned: 10, spent: 2, available: 8 };
      if (path.includes("list_character_point_ledger")) return [{ id: "l1", entry_type: "spend", category: "skills", delta: -2, description: "Навык", created_at: "2026-12-30T12:00:00Z" }];
      if (path.includes("list_character_trait_history")) return [{ id: "t1", trait_name: "Ночное зрение", previous_level: 0, new_level: 1, cp_cost: 5 }];
      if (path.includes("adjust_character_attribute")) return {
        attribute: body.p_attribute, previous_value: 10, new_value: 10 + body.p_direction,
        cost: body.p_direction > 0 ? 10 : 0, refunded: 0, available: body.p_direction > 0 ? 0 : 10,
        notification_count: 1
      };
      if (path.includes("adjust_secondary_characteristic")) return { key: "hp", previous_value: 10, new_value: 11, cost: 2, refunded: 0, available: 8, notification_count: 1 };
      if (path.includes("adjust_character_skill")) return { skill_id: body.p_skill_id, previous_points: 0, new_points: 1, cost: 1, refunded: 0, previous_level: null, new_level: 9, available: 7, notification_count: 1 };
      if (path.includes("adjust_character_trait")) return { trait_id: body.p_catalog_trait_id, previous_level: 0, new_level: 1, cost: 5, refunded: 0, available: 3, notification_count: 1 };
      if (path.includes("adjust_character_global_trait")) return { library_entry_id: body.p_library_entry_id, trait_type: "advantage", previous_level: 0, new_level: 1, cost: 5, refunded: 0, available: 3, notification_count: 1 };
      if (path.includes("purchase_character_global_perk")) return { library_entry_id: body.p_library_entry_id, perk_name: "Shtick", cost: body.p_selected_cost, available: 6 };
      if (path.includes("list_campaign_notifications")) return [{ id: "n1", type: "attribute_purchased", payload: { attribute: "st" } }];
      if (path.includes("mark_campaign_notification_read")) return true;
      return [{ id: "ch1", campaign_id: body.campaign_id, owner_id: body.owner_id, version: 1 }];
    },
    patch: async (path, body, options) => {
      calls.push(["PATCH", path, body, options]);
      return [{ id: "ch1", ...body, version: 2 }];
    }
  };
  return {
    api: createCharacterApi(http, { requestWithAuth: request => request() }),
    calls,
    http
  };
}

test("lists campaign characters through the server-filtered RPC", async () => {
  const { api, calls } = harness();
  const result = await api.list("campaign 1");
  assert.equal(result.length, 1);
  assert.equal(calls[0][0], "POST");
  assert.equal(calls[0][1], "/rest/v1/rpc/list_campaign_characters");
  assert.deepEqual(calls[0][2], { p_campaign_id: "campaign 1" });
});

test("loads a character through the server-filtered RPC", async () => {
  const { api, calls } = harness();
  const result = await api.get("ch1");
  assert.equal(result.id, "ch1");
  assert.equal(calls[0][1], "/rest/v1/rpc/get_character_sheet");
  assert.deepEqual(calls[0][2], { p_character_id: "ch1" });
  await assert.rejects(api.get(""), TypeError);
});

test("creates a character through the atomic idempotent RPC and reads its safe representation", async () => {
  const { api, calls } = harness();
  const key = "12345678-1234-4234-8234-123456789012";
  const result = await api.create({
    campaignId: "c1", ownerId: "u1", name: "  Элара  ",
    concept: " Следопыт ", data: emptyCharacterData(), idempotencyKey: key
  });
  assert.equal(result.id, "ch1");
  assert.equal(calls[0][1], "/rest/v1/rpc/create_character_idempotent");
  assert.deepEqual(calls[0][2], {
    p_campaign_id: "c1", p_owner_id: "u1", p_name: "Элара",
    p_concept: "Следопыт", p_data: emptyCharacterData(), p_idempotency_key: key
  });
  assert.equal(calls[1][1], "/rest/v1/rpc/get_character_sheet");
});

test("looks up an actor-scoped character creation status including deletion tombstones", async () => {
  const { api, calls } = harness();
  assert.deepEqual(await api.getCreationResult("12345678-1234-4234-8234-123456789012"), {
    operation_found: true, character_id: "ch1", character_exists: true
  });
  assert.equal(calls[0][1], "/rest/v1/rpc/get_character_creation_status");
  assert.deepEqual(calls[0][2], { p_idempotency_key: "12345678-1234-4234-8234-123456789012" });
  await assert.rejects(api.getCreationResult(""), TypeError);
});

test("rejects initial perks before sending a character insert without a starting CP budget", async () => {
  const { api, calls } = harness();
  const data = emptyCharacterData();
  data.perks = [{ id: "p1", name: "Фишка", notes: "", cost: 1 }];
  await assert.rejects(
    api.create({ campaignId: "c1", ownerId: "u1", name: "Элара", data, idempotencyKey: "key" }),
    /стартовый бюджет CP/
  );
  assert.equal(calls.length, 0);
});

test("rejects missing ids, blank or oversized names, long concept and invalid data", async () => {
  const { api } = harness();
  await assert.rejects(api.create({ name: "x" }), TypeError);
  await assert.rejects(api.create({ campaignId: "c1", ownerId: "u1", name: " ", idempotencyKey: "key" }), TypeError);
  await assert.rejects(api.create({ campaignId: "c1", ownerId: "u1", name: "x".repeat(121), idempotencyKey: "key" }), TypeError);
  await assert.rejects(api.create({ campaignId: "c1", ownerId: "u1", name: "x", concept: "x".repeat(501), idempotencyKey: "key" }), TypeError);
  await assert.rejects(api.create({ campaignId: "c1", ownerId: "u1", name: "x", data: [], idempotencyKey: "key" }), TypeError);
  await assert.rejects(api.create({ campaignId: "c1", ownerId: "u1", name: "x", data: { schema_version: 3 }, idempotencyKey: "key" }), /Версия структуры/);
  await assert.rejects(api.create({ campaignId: "c1", ownerId: "u1", name: "x", data: { ...emptyCharacterData(), attributes: { st: "10" } }, idempotencyKey: "key" }), /должна быть числом/);
});

test("persists all section visibility flags independently from character version", async () => {
  const { api, calls } = harness();
  const visibility = {
    general: true, attributes: true, skills: false, advantages: true,
    disadvantages: false, quirks: true, perks: false,
    combat: true, equipment: false, notes: true
  };
  await api.updateVisibility("ch1", visibility);
  assert.deepEqual(calls[0][2], { visible_sections: visibility });
  assert.match(calls[0][1], /id=eq\.ch1/);
  assert.doesNotMatch(calls[0][1], /version=eq/);
  assert.match(calls[0][1], /select=id,visible_sections,version/);
  await assert.rejects(api.updateVisibility("ch1", { skills: false }), /видимость всех разделов/);
  await assert.rejects(api.updateVisibility("", visibility), TypeError);
});

test("updates only supplied fields and reloads the filtered representation", async () => {
  const { api, calls } = harness();
  const result = await api.update("ch1", {
    name: "Элара II", expectedVersion: 1, data: { ...emptyCharacterData(), notes: "Обновлено" }
  });
  assert.equal(result.version, 1);
  assert.deepEqual(calls[0][2], { name: "Элара II", data: { ...emptyCharacterData(), notes: "Обновлено" } });
  assert.match(calls[0][1], /version=eq\.1/);
  assert.match(calls[0][1], /select=id,version/);
  assert.equal(calls[1][1], "/rest/v1/rpc/get_character_sheet");
  await assert.rejects(api.update("ch1", { name: "x" }), TypeError);
  await assert.rejects(api.update("ch1", { expectedVersion: 1 }), TypeError);
});

test("changes primary and secondary characteristics directly through protected CP RPCs", async () => {
  const { api, calls } = harness();
  const key = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  assert.deepEqual(await api.adjustAttribute("ch1", "st", 1, key), {
    attribute: "st", previous_value: 10, new_value: 11, cost: 10, refunded: 0, available: 0, notification_count: 1
  });
  assert.deepEqual(await api.adjustAttribute("ch1", "st", -1, "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"), {
    attribute: "st", previous_value: 10, new_value: 9, cost: 0, refunded: 0, available: 10, notification_count: 1
  });
  assert.deepEqual(await api.adjustSecondaryCharacteristic("ch1", "hp", 1, "cccccccc-cccc-4ccc-8ccc-cccccccccccc"), {
    key: "hp", previous_value: 10, new_value: 11, cost: 2, refunded: 0, available: 8, notification_count: 1
  });
  const primaryCall = calls.find(call => call[1] === "/rest/v1/rpc/adjust_character_attribute");
  assert.deepEqual(primaryCall[2], {
    p_character_id: "ch1", p_attribute: "st", p_direction: 1, p_idempotency_key: key
  });
  const secondaryCall = calls.find(call => call[1] === "/rest/v1/rpc/adjust_secondary_characteristic");
  assert.deepEqual(secondaryCall[2], {
    p_character_id: "ch1", p_stat_key: "hp", p_direction: 1,
    p_idempotency_key: "cccccccc-cccc-4ccc-8ccc-cccccccccccc"
  });
  assert.deepEqual(await api.listCampaignNotifications("c1"), [
    { id: "n1", type: "attribute_purchased", payload: { attribute: "st" } }
  ]);
  assert.equal(await api.markCampaignNotificationRead("n1"), true);
  await assert.rejects(api.adjustAttribute("ch1", "will", 1, "key"), TypeError);
  await assert.rejects(api.adjustAttribute("ch1", "st", 0, "key"), TypeError);
  await assert.rejects(api.adjustAttribute("", "st", -1, "key"), TypeError);
  await assert.rejects(api.adjustSecondaryCharacteristic("ch1", "dodge", 1, "key"), TypeError);
  await assert.rejects(api.adjustSecondaryCharacteristic("ch1", "hp", -2, "key"), TypeError);
  await assert.rejects(api.adjustSecondaryCharacteristic("ch1", "hp", 1), TypeError);
  await assert.rejects(api.listCampaignNotifications(""), TypeError);
  await assert.rejects(api.markCampaignNotificationRead(""), TypeError);
});

test("adjusts a trait using a global library entry without campaign catalog ids", async () => {
  const { api, calls } = harness();
  const key = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
  const result = await api.adjustGlobalTrait("ch1", "lib-trait-1", 1, key);
  assert.equal(result.trait_type, "advantage");
  const call = calls.find(item => item[1] === "/rest/v1/rpc/adjust_character_global_trait");
  assert.deepEqual(call[2], {
    p_character_id: "ch1", p_library_entry_id: "lib-trait-1",
    p_direction: 1, p_idempotency_key: key
  });
  await assert.rejects(api.adjustGlobalTrait("", "lib-trait-1", 1, key), TypeError);
  await assert.rejects(api.adjustGlobalTrait("ch1", "", 1, key), TypeError);
  await assert.rejects(api.adjustGlobalTrait("ch1", "lib-trait-1", 0, key), TypeError);
  await assert.rejects(api.adjustGlobalTrait("ch1", "lib-trait-1", -1, ""), TypeError);
});

test("reports a version conflict when no row matches the expected version", async () => {
  const { api, http } = harness();
  http.patch = async () => [];
  await assert.rejects(
    api.update("ch1", { name: "Элара", expectedVersion: 1 }),
    error => error.code === "CHARACTER_VERSION_CONFLICT"
  );
});


test("prepares a recognizable legacy character in memory before explicit update", async () => {
  const { api, calls, http } = harness();
  const legacy = emptyCharacterData();
  delete legacy.schema_version;
  legacy.skills = [" Фехтование "];
  http.patch = async (path, body, options) => {
    calls.push(["PATCH", path, body, options]);
    return [{ id: "ch1", version: 2 }];
  };
  await api.update("ch1", { expectedVersion: 1, data: legacy });
  assert.equal(legacy.schema_version, undefined);
  assert.equal(calls[0][2].data.schema_version, 2);
  assert.deepEqual(calls[0][2].data.skills, [
    { id: "legacy-skills-1", name: "Фехтование", notes: "" }
  ]);
  assert.deepEqual(calls[0][2].data.combat.quick_access, { attributes: [], skills: [], weapons: [] });
});

test("does not send an update for unknown or malformed character schema versions", async () => {
  const { api, calls } = harness();
  for (const schema_version of [0, 3, "1", null]) {
    await assert.rejects(
      api.update("ch1", { expectedVersion: 1, data: { ...emptyCharacterData(), schema_version } })
    );
  }
  assert.equal(calls.filter(call => call[0] === "PATCH").length, 0);
});


test("supports idempotent GM CP awards without exposing approval workflows", async () => {
  const { api, calls } = harness();
  const key = "abababab-abab-4bab-8bab-abababababab";
  assert.deepEqual(await api.getPointAccount("ch1"), { earned: 10, spent: 2, available: 8 });
  await api.awardPoints("ch1", 5, "Награда", key);
  const call = calls.find(item => item[1] === "/rest/v1/rpc/award_character_points");
  assert.deepEqual(call[2], {
    p_character_id: "ch1", p_amount: 5, p_description: "Награда", p_idempotency_key: key
  });
  assert.equal(api.requestSecondaryAdvancement, undefined);
  assert.equal(api.reviewSecondaryAdvancement, undefined);
  assert.equal(api.getAdvancementPolicy, undefined);
  assert.equal(api.setAdvancementPolicy, undefined);
  await assert.rejects(api.awardPoints("ch1", 0, "bad", key), TypeError);
  await assert.rejects(api.awardPoints("ch1", 5, "Награда"), TypeError);
});


test("adjusts skill points through the protected CP RPC and validates inputs", async () => {
  const { api, calls } = harness();
  const key = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
  const result = await api.adjustSkill("ch1", "skill-1", 1, "easy", "dx", key);
  assert.equal(result.skill_id, "skill-1");
  const call = calls.find(item => item[1] === "/rest/v1/rpc/adjust_character_skill");
  assert.deepEqual(call[2], {
    p_character_id: "ch1", p_skill_id: "skill-1", p_direction: 1,
    p_difficulty: "easy", p_attribute: "dx", p_idempotency_key: key
  });
  await assert.rejects(api.adjustSkill("ch1", "", 1, "easy", "dx", key), TypeError);
  await assert.rejects(api.adjustSkill("ch1", "skill-1", 1, "legendary", "dx", key), TypeError);
  await assert.rejects(api.adjustSkill("ch1", "skill-1", 1, "easy", "foo", key), TypeError);
  await api.adjustSkill("ch1", "skill-1", 1, "average", "per", "12121212-1212-4121-8121-121212121212");
  await assert.rejects(api.adjustSkill("ch1", "skill-1", 0, "easy", "dx", key), TypeError);
});


test("adjusts catalog-backed advantages and disadvantages through the protected CP RPC", async () => {
  const { api, calls } = harness();
  const key = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const result = await api.adjustTrait("ch1", "trait-1", 1, key, ["11111111-1111-4111-8111-111111111111"]);
  assert.equal(result.cost, 5);
  const call = calls.find(item => item[1] === "/rest/v1/rpc/adjust_character_trait_v2");
  assert.deepEqual(call[2], {
    p_character_id: "ch1", p_catalog_trait_id: "trait-1",
    p_direction: 1, p_modifier_ids: ["11111111-1111-4111-8111-111111111111"], p_idempotency_key: key
  });
  await assert.rejects(api.adjustTrait("", "trait-1", 1, key), TypeError);
  await assert.rejects(api.adjustTrait("ch1", "", 1, key), TypeError);
  await assert.rejects(api.adjustTrait("ch1", "trait-1", 0, key), TypeError);
  await assert.rejects(api.adjustTrait("ch1", "trait-1", -1, ""), TypeError);
  await assert.rejects(api.adjustTrait("ch1", "trait-1", 1, key, ["", ""]), TypeError);
  await assert.rejects(api.adjustTrait("ch1", "trait-1", 1, key, ["x", "x"]), TypeError);
});

test("lists the character CP ledger with a bounded server-side limit", async () => {
  const { api, calls } = harness();
  const result = await api.listPointLedger("ch1", 25);
  assert.equal(result.length, 1);
  assert.equal(result[0].delta, -2);
  const call = calls.find(item => item[1] === "/rest/v1/rpc/list_character_point_ledger");
  assert.deepEqual(call[2], { p_character_id: "ch1", p_limit: 25 });
  await assert.rejects(api.listPointLedger(""), TypeError);
  await assert.rejects(api.listPointLedger("ch1", 0), TypeError);
  await assert.rejects(api.listPointLedger("ch1", 101), TypeError);
  await assert.rejects(api.listPointLedger("ch1", 1.5), TypeError);
});


test("lists persistent trait history with a bounded server-side limit", async () => {
  const { api, calls } = harness();
  const result = await api.listTraitHistory("ch1", 25);
  assert.equal(result.length, 1);
  assert.equal(result[0].trait_name, "Ночное зрение");
  const call = calls.find(item => item[1] === "/rest/v1/rpc/list_character_trait_history");
  assert.deepEqual(call[2], { p_character_id: "ch1", p_limit: 25 });
  await assert.rejects(api.listTraitHistory(""), TypeError);
  await assert.rejects(api.listTraitHistory("ch1", 0), TypeError);
  await assert.rejects(api.listTraitHistory("ch1", 101), TypeError);
  await assert.rejects(api.listTraitHistory("ch1", 1.5), TypeError);
});


test("purchases a global perk through the idempotent server RPC", async () => {
  const { api, calls } = harness();
  const result = await api.purchaseGlobalPerk("ch1", "perk-1", 2, "00000000-0000-4000-8000-000000000001");
  assert.equal(result.cost, 2);
  const call = calls.find(item => item[1] === "/rest/v1/rpc/purchase_character_global_perk");
  assert.deepEqual(call[2], {
    p_character_id: "ch1", p_library_entry_id: "perk-1",
    p_selected_cost: 2, p_idempotency_key: "00000000-0000-4000-8000-000000000001"
  });
});

test("rejects malformed global perk purchase requests", async () => {
  const { api } = harness();
  await assert.rejects(api.purchaseGlobalPerk("", "perk-1", 1, "key"), TypeError);
  await assert.rejects(api.purchaseGlobalPerk("ch1", "", 1, "key"), TypeError);
  await assert.rejects(api.purchaseGlobalPerk("ch1", "perk-1", 0, "key"), TypeError);
  await assert.rejects(api.purchaseGlobalPerk("ch1", "perk-1", 1.5, "key"), TypeError);
  await assert.rejects(api.purchaseGlobalPerk("ch1", "perk-1", 1001, "key"), TypeError);
  await assert.rejects(api.purchaseGlobalPerk("ch1", "perk-1", 1, ""), TypeError);
});
