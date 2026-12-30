import test from "node:test";
import assert from "node:assert/strict";
import { createCampaignApi } from "../src/api/campaign-api.mjs";

function harness() {
  const calls = [];
  const http = {
    get: async (path, options) => { calls.push(["GET", path, options]); return []; },
    post: async (path, body) => { calls.push(["POST", path, body]); return path.endsWith("/has_campaign_permission") ? true : [{ id: "c1", ...body }]; },
    patch: async (path, body, options) => { calls.push(["PATCH", path, body, options]); return [{ id: "c1", ...body }]; }
  };
  const session = { requestWithAuth: fn => fn() };
  return { api: createCampaignApi(http, session), calls };
}

test("lists active campaigns and creates through the approved RPC", async () => {
  const { api, calls } = harness();
  await api.list();
  assert.match(calls[0][1], /archived_at=is\.null/);
  await api.create({ title: "  Тёмные земли ", summary: " Кратко " });
  assert.equal(calls[1][1], "/rest/v1/rpc/create_campaign");
  assert.deepEqual(calls[1][2], { p_title: "Тёмные земли", p_summary: "Кратко", p_description: null });
});

test("validates campaign fields and update allowlist", async () => {
  const { api, calls } = harness();
  await assert.rejects(api.create({ title: " " }), TypeError);
  await assert.rejects(api.create({ title: "x".repeat(121) }), TypeError);
  await api.update("c1", { title: " New ", description: "Details" });
  assert.deepEqual(calls[0][2], { title: "New", description: "Details" });
  await assert.rejects(api.update("c1", {}), TypeError);
});

test("lists members and resolves only their public profile fields", async () => {
  const calls = [];
  const http = { get: async path => {
    calls.push(path);
    if (path.includes("campaign_members")) return [{ user_id: "u1", role: "owner" }];
    return [{ id: "u1", display_name: "Мастер" }];
  }};
  const api = createCampaignApi(http, { requestWithAuth: fn => fn() });
  const result = await api.listMembers("c1");
  assert.equal(result[0].profile.display_name, "Мастер");
  assert.match(calls[1], /select=id,display_name,avatar_path/);
});

test("role changes and removal use server-side RPCs", async () => {
  const { api, calls } = harness();
  await api.changeMemberRole("c1", "u2", "gm");
  assert.equal(calls[0][1], "/rest/v1/rpc/change_member_role");
  await api.removeMember("c1", "u2");
  assert.equal(calls[1][1], "/rest/v1/rpc/remove_campaign_member");
  await assert.rejects(api.changeMemberRole("c1", "u2", "owner"), TypeError);
});

test("invitation creation, revocation and redemption use approved RPC contracts", async () => {
  const { api, calls } = harness();
  await api.createInvitation("c1", { role: "player", expiresIn: "7 days", maxUses: 2 });
  assert.deepEqual(calls[0][2], {
    p_campaign_id: "c1", p_role: "player", p_expires_in: "7 days", p_max_uses: 2
  });
  await api.revokeInvitation("i1");
  assert.equal(calls[1][1], "/rest/v1/rpc/revoke_campaign_invitation");
  await api.redeemInvitation(" abcd-efghjk ");
  assert.equal(calls[2][1], "/rest/v1/rpc/redeem_campaign_invitation");
  assert.equal(calls[2][2].p_code, "ABCDEFGHJK");
  await assert.rejects(api.redeemInvitation("123"), TypeError);
  await assert.rejects(api.createInvitation("c1", { maxUses: 1001 }), TypeError);
});

test("checks permissions for the authenticated user without accepting a user id", async () => {
  const { api, calls } = harness();
  const result = await api.hasPermission("c1", "campaign.archive");
  assert.equal(result, true);
  assert.equal(calls[0][1], "/rest/v1/rpc/has_campaign_permission");
  assert.deepEqual(calls[0][2], {
    p_campaign_id: "c1", p_permission: "campaign.archive"
  });
  assert.equal(Object.hasOwn(calls[0][2], "p_user_id"), false);
  await assert.rejects(api.hasPermission("c1", "bad permission"), TypeError);
  await assert.rejects(api.hasPermission("", "campaign.archive"), TypeError);
});


test("lists campaign materials and exposes only dedicated RPC operations", async () => {
 const { api, calls } = harness();
 await api.listMaterials("c1");
 assert.equal(calls[0][1],"/rest/v1/rpc/list_campaign_materials");
 await api.saveMaterial("c1",{type:"npc",title:"NPC",payload:{name:"Лис"}});
 assert.equal(calls[1][1],"/rest/v1/rpc/save_campaign_material");
 assert.equal(calls[1][2].p_payload.name,"Лис");
 await api.setMaterialVisibility("c1","m1",true,["name"]);
 assert.equal(calls[2][1],"/rest/v1/rpc/set_campaign_material_visibility");
 await api.archiveMaterial("c1","m1");
 assert.equal(calls[3][1],"/rest/v1/rpc/archive_campaign_material");
});

test("rejects invalid material types, unknown fields, oversized content and invalid visibility", async () => {
 const { api } = harness();
 await assert.rejects(api.saveMaterial("c1",{type:"script",title:"X",payload:{}}),TypeError);
 await assert.rejects(api.saveMaterial("c1",{type:"npc",title:"X",payload:{arbitrary_code:"x"}}),TypeError);
 await assert.rejects(api.saveMaterial("c1",{type:"note",title:"X",payload:{body:"x".repeat(40000)}}),TypeError);
 await assert.rejects(api.setMaterialVisibility("c1","m1","yes",[]),TypeError);
});


test("manages a trusted campaign trait catalog through dedicated RPCs", async () => {
  const { api, calls } = harness();
  await api.listTraitCatalog("c1");
  assert.equal(calls[0][1], "/rest/v1/rpc/list_campaign_trait_catalog");
  await api.saveTraitCatalogEntry("c1", {
    traitType: "advantage", name: "Ночное зрение", costMode: "fixed", baseCost: 5, maxLevel: 1
  });
  assert.equal(calls[1][1], "/rest/v1/rpc/save_campaign_trait_catalog_entry_v3");
  assert.deepEqual(calls[1][2], {
    p_campaign_id: "c1", p_trait_id: null, p_trait_type: "advantage",
    p_name: "Ночное зрение", p_description: "", p_cost_mode: "fixed",
    p_base_cost: 5, p_max_level: 1, p_source: "campaign custom", p_allowed_modifiers: [],\n    p_prerequisites: [], p_incompatible_trait_ids: []
  });
  await api.archiveTraitCatalogEntry("c1", "trait-1");
  assert.equal(calls[2][1], "/rest/v1/rpc/archive_campaign_trait_catalog_entry");
  await assert.rejects(api.saveTraitCatalogEntry("c1", {
    traitType: "advantage", name: "x", costMode: "fixed", baseCost: 1, maxLevel: 2
  }), TypeError);
  await assert.rejects(api.saveTraitCatalogEntry("c1", {
    traitType: "advantage", name: "x", costMode: "fixed", baseCost: 0, maxLevel: 1
  }), TypeError);
  const modifierId = "11111111-1111-4111-8111-111111111111";
  await api.saveTraitCatalogEntry("c1", {
    traitType: "advantage", name: "Усиленное зрение", costMode: "fixed", baseCost: 5, maxLevel: 1,
    allowedModifiers: [{ id: modifierId, name: "Усиление", kind: "enhancement", percent: 50 }]
  });
  assert.equal(calls[3][1], "/rest/v1/rpc/save_campaign_trait_catalog_entry_v3");
  assert.deepEqual(calls[3][2].p_allowed_modifiers, [
    { id: modifierId, name: "Усиление", kind: "enhancement", percent: 50, source: "" }
  ]);
  await assert.rejects(api.saveTraitCatalogEntry("c1", {
    traitType: "disadvantage", name: "x", costMode: "fixed", baseCost: 1, maxLevel: 1,
    allowedModifiers: [{ id: modifierId, name: "Усиление", kind: "enhancement", percent: 50 }]
  }), TypeError);
  await assert.rejects(api.saveTraitCatalogEntry("c1", {
    traitType: "advantage", name: "x", costMode: "fixed", baseCost: 1, maxLevel: 1,
    allowedModifiers: [{ id: modifierId, name: "Ограничение", kind: "limitation", percent: -50 },
      { id: "22222222-2222-4222-8222-222222222222", name: "Ограничение 2", kind: "limitation", percent: -40 }]
  }), /−80%/);
  await assert.rejects(api.saveTraitCatalogEntry("c1", {
    traitType: "advantage", name: "x", costMode: "fixed", baseCost: 1, maxLevel: 1,
    allowedModifiers: [{ id: modifierId, name: "Усиление A", kind: "enhancement", percent: 600 },
      { id: "22222222-2222-4222-8222-222222222222", name: "Усиление B", kind: "enhancement", percent: 500 }]
  }), /\+1000%/);
  const prerequisiteId = "33333333-3333-4333-8333-333333333333";
  const incompatibleId = "44444444-4444-4444-8444-444444444444";
  await api.saveTraitCatalogEntry("c1", {
    traitType: "advantage", name: "Магическая подготовка", costMode: "fixed", baseCost: 10, maxLevel: 1,
    prerequisites: [{ traitId: prerequisiteId, minLevel: 2 }],
    incompatibleTraitIds: [incompatibleId]
  });
  assert.deepEqual(calls[4][2].p_prerequisites, [{ trait_id: prerequisiteId, min_level: 2 }]);
  assert.deepEqual(calls[4][2].p_incompatible_trait_ids, [incompatibleId]);
  await assert.rejects(api.saveTraitCatalogEntry("c1", {
    traitType: "advantage", name: "x", costMode: "fixed", baseCost: 1, maxLevel: 1,
    prerequisites: [{ traitId: prerequisiteId, minLevel: 0 }]
  }), TypeError);
  await assert.rejects(api.saveTraitCatalogEntry("c1", {
    traitType: "advantage", name: "x", costMode: "fixed", baseCost: 1, maxLevel: 1,
    incompatibleTraitIds: [incompatibleId, incompatibleId]
  }), TypeError);
  await assert.rejects(api.saveTraitCatalogEntry("c1", {
    id: prerequisiteId, traitType: "advantage", name: "x", costMode: "fixed", baseCost: 1, maxLevel: 1,
    prerequisites: [{ traitId: incompatibleId, minLevel: 1 }],
    incompatibleTraitIds: [incompatibleId]
  }), TypeError);

});
