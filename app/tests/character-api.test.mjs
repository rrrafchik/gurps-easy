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
      disadvantages: true, combat: true, equipment: true, notes: true
    }, version: 1
  };
  const http = {
    get: async path => { calls.push(["GET", path]); return []; },
    post: async (path, body, options) => {
      calls.push(["POST", path, body, options]);
      if (path.includes("list_campaign_characters")) return [sheet];
      if (path.includes("get_character_sheet")) return sheet;
      if (path.includes("get_character_point_account")) return { earned: 10, spent: 2, available: 8 };
      if (path.includes("get_campaign_advancement_policy")) return { attributes: "self" };
      if (path.includes("purchase_character_attribute")) return { attribute: "st", previous_value: 10, new_value: 11, cost: 10, available: 0, notification_count: 1 };
      if (path.includes("list_campaign_notifications")) return [{ id: "n1", type: "attribute_purchased", payload: { attribute: "st" } }];
      if (path.includes("mark_campaign_notification_read")) return true;
      if (path.includes("list_campaign_secondary_advancement_requests")) return [{ id: "req1" }];
      if (path.includes("list_character_secondary_advancement_requests")) return [{ id: "req1" }];
      if (path.includes("request_secondary_character_advancement")) return { id: "req1", status: "pending" };
      if (path.includes("review_secondary_character_advancement")) return { id: "req1", status: "approved" };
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

test("creates a character and then reads its safe server representation", async () => {
  const { api, calls } = harness();
  const result = await api.create({
    campaignId: "c1", ownerId: "u1", name: "  Элара  ",
    concept: " Следопыт ", data: emptyCharacterData()
  });
  assert.equal(result.id, "ch1");
  assert.match(calls[0][1], /characters\?select=id,campaign_id,owner_id/);
  assert.deepEqual(calls[0][2], {
    campaign_id: "c1", owner_id: "u1", name: "Элара",
    concept: "Следопыт", data: emptyCharacterData()
  });
  assert.equal(calls[0][3].headers.Prefer, "return=representation");
  assert.equal(calls[1][1], "/rest/v1/rpc/get_character_sheet");
});

test("rejects missing ids, blank or oversized names, long concept and invalid data", async () => {
  const { api } = harness();
  await assert.rejects(api.create({ name: "x" }), TypeError);
  await assert.rejects(api.create({ campaignId: "c1", ownerId: "u1", name: " " }), TypeError);
  await assert.rejects(api.create({ campaignId: "c1", ownerId: "u1", name: "x".repeat(121) }), TypeError);
  await assert.rejects(api.create({ campaignId: "c1", ownerId: "u1", name: "x", concept: "x".repeat(501) }), TypeError);
  await assert.rejects(api.create({ campaignId: "c1", ownerId: "u1", name: "x", data: [] }), TypeError);
  await assert.rejects(api.create({ campaignId: "c1", ownerId: "u1", name: "x", data: { schema_version: 3 } }), /Версия структуры/);
  await assert.rejects(api.create({ campaignId: "c1", ownerId: "u1", name: "x", data: { ...emptyCharacterData(), attributes: { st: "10" } } }), /должна быть числом/);
});

test("persists all section visibility flags independently from character version", async () => {
  const { api, calls } = harness();
  const visibility = {
    general: true, attributes: true, skills: false, advantages: true,
    disadvantages: false, combat: true, equipment: false, notes: true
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

test("purchases primary attributes and reads/marks GM notifications through protected RPCs", async () => {
  const { api, calls } = harness();
  assert.deepEqual(await api.purchaseAttribute("ch1", "st", "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"), {
    attribute: "st", previous_value: 10, new_value: 11, cost: 10, available: 0, notification_count: 1
  });
  assert.deepEqual(await api.listCampaignNotifications("c1"), [
    { id: "n1", type: "attribute_purchased", payload: { attribute: "st" } }
  ]);
  assert.equal(await api.markCampaignNotificationRead("n1"), true);
  const purchaseCall = calls.find(call => call[1] === "/rest/v1/rpc/purchase_character_attribute");
  assert.deepEqual(purchaseCall[2], {
    p_character_id: "ch1", p_attribute: "st", p_idempotency_key: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
  });
  assert.ok(calls.some(call => call[1] === "/rest/v1/rpc/list_campaign_notifications"));
  assert.ok(calls.some(call => call[1] === "/rest/v1/rpc/mark_campaign_notification_read"));
  await assert.rejects(api.purchaseAttribute("ch1", "will", "key"), TypeError);
  await assert.rejects(api.purchaseAttribute("", "st", "key"), TypeError);
  await assert.rejects(api.purchaseAttribute("ch1", "st"), TypeError);
  await assert.rejects(api.listCampaignNotifications(""), TypeError);
  await assert.rejects(api.markCampaignNotificationRead(""), TypeError);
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


test("uses protected RPCs for CP, GM-approved secondary requests and campaign policy", async () => {
  const { api, calls } = harness();
  assert.deepEqual(await api.getPointAccount("ch1"), { earned: 10, spent: 2, available: 8 });
  await api.awardPoints("ch1", 5, "Награда");
  assert.deepEqual(await api.requestSecondaryAdvancement("ch1", "basicSpeed"), { id: "req1", status: "pending" });
  assert.deepEqual(await api.listCampaignSecondaryAdvancementRequests("c1"), [{ id: "req1" }]);
  assert.deepEqual(await api.listCharacterSecondaryAdvancementRequests("ch1"), [{ id: "req1" }]);
  assert.deepEqual(await api.reviewSecondaryAdvancement("req1", true), { id: "req1", status: "approved" });
  assert.deepEqual(await api.getAdvancementPolicy("c1"), { attributes: "self" });
  await api.setAdvancementPolicy("c1", { attributes: "self" });
  assert.ok(calls.some(call => call[1] === "/rest/v1/rpc/award_character_points"));
  assert.ok(calls.some(call => call[1] === "/rest/v1/rpc/request_secondary_character_advancement"));
  assert.ok(calls.some(call => call[1] === "/rest/v1/rpc/list_campaign_secondary_advancement_requests"));
  assert.ok(calls.some(call => call[1] === "/rest/v1/rpc/list_character_secondary_advancement_requests"));
  assert.ok(calls.some(call => call[1] === "/rest/v1/rpc/review_secondary_character_advancement"));
  assert.ok(calls.some(call => call[1] === "/rest/v1/rpc/set_campaign_advancement_policy"));
  assert.equal(api.purchaseSecondaryAdjustment, undefined);
  await assert.rejects(api.requestSecondaryAdvancement("ch1", "dodge"), TypeError);
  await assert.rejects(api.reviewSecondaryAdvancement("req1", "yes"), TypeError);
  await assert.rejects(api.awardPoints("ch1", 0, "bad"), TypeError);
});
