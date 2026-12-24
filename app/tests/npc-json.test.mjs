import test from "node:test";
import assert from "node:assert/strict";
import { parseNpcJson, migrateLegacyNpcPayload, getNpcPublicFields } from "../src/campaign/npc-json.mjs";

test("imports a native GURPS Easy character export as one stat block", () => {
 const result=parseNpcJson(JSON.stringify({schema_version:2,attributes:{st:12,dx:11,iq:10,ht:12},skills:[{name:"Фехтование"}],equipment:[]}));
 assert.equal(result.source_format,"gurps-easy");
 assert.equal(result.attributes.st,12);
 assert.deepEqual(result.stat_block.skills,[{name:"Фехтование"}]);
});

test("imports common external JSON wrappers and preserves unknown data", () => {
 const result=parseNpcJson(JSON.stringify({character:{name:"NPC",stats:{st:14,dx:10},traits:["Вампир"],custom:{danger:9}}}));
 assert.equal(result.source_format,"external-json");
 assert.equal(result.attributes.st,14);
 assert.deepEqual(result.stat_block.traits,["Вампир"]);
 assert.deepEqual(result.stat_block.custom,{danger:9});
});

test("rejects malformed, non-object and oversized JSON", () => {
 assert.throws(()=>parseNpcJson("{"),/корректным JSON/);
 assert.throws(()=>parseNpcJson("[]"),/должен быть объектом/);
 assert.throws(()=>parseNpcJson(" ".repeat(32769)),/32 КБ/);
});

test("migrates fragmented legacy NPC sections into one block without losing content", () => {
 const migrated=migrateLegacyNpcPayload({name:"Барон",description:"Вампир",stats:{st:15},skills:["Скрытность"],secrets:"Боится огня"});
 assert.deepEqual(migrated.stat_block,{stats:{st:15},skills:["Скрытность"],secrets:"Боится огня"});
 assert.equal(migrated.name,"Барон");
 assert.equal("skills" in migrated,false);
});

test("public projection excludes GM notes and complete stat block", () => {
 assert.deepEqual(getNpcPublicFields({name:"Барон",description:"Хозяин замка",gm_notes:"Вампир",stat_block:{stats:{st:15}}}),{
  name:"Барон",description:"Хозяин замка"
 });
});
