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
