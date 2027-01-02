import test from "node:test";
import assert from "node:assert/strict";
import { createLibraryApi } from "../src/api/library-api.mjs";

function harness(result=[]) {
 const calls=[];
 const http={post:async(path,body)=>{calls.push({path,body});return result;}};
 const session={requestWithAuth:fn=>fn()};
 return {api:createLibraryApi(http,session),calls};
}

test("global library listing uses site-wide RPC filters",async()=>{
 const {api,calls}=harness([{id:"e1"}]);
 const rows=await api.list({type:"skill",search:"меч"});
 assert.equal(rows[0].id,"e1");
 assert.equal(calls[0].path,"/rest/v1/rpc/list_global_library_entries");
 assert.deepEqual(calls[0].body,{p_entry_type:"skill",p_search:"меч",p_include_archived:false});
});

test("global Homebrew save validates and serializes typed fields",async()=>{
 const {api,calls}=harness([{id:"e2"}]);
 await api.save({name:"Ночное зрение",type:"advantage",costMode:"fixed",baseCost:15,maxLevel:1,tags:"зрение, ночное"});
 assert.equal(calls[0].path,"/rest/v1/rpc/save_global_library_entry");
 assert.equal(calls[0].body.p_name,"Ночное зрение");
 assert.equal(calls[0].body.p_base_cost,15);
 assert.deepEqual(calls[0].body.p_tags,["зрение","ночное"]);
 assert.equal(calls[0].body.p_entry_id,null);
});

test("global library rejects invalid type, cost and oversized data",async()=>{
 const {api,calls}=harness();
 await assert.rejects(api.list({type:"campaign"}),TypeError);
 await assert.rejects(api.save({name:"",type:"other"}),TypeError);
 await assert.rejects(api.save({name:"x",type:"other",costMode:"fixed",baseCost:-1}),TypeError);
 await assert.rejects(api.save({name:"x",type:"other",costMode:"fixed",baseCost:1,maxLevel:2}),TypeError);
 assert.equal(calls.length,0);
});


test("global library accepts quirks as a distinct category",async()=>{
 const {api,calls}=harness([{id:"q1",entry_type:"quirk"}]);
 const rows=await api.list({type:"quirk",search:"упрямство"});
 assert.equal(rows[0].entry_type,"quirk");
 assert.equal(calls[0].body.p_entry_type,"quirk");
 await api.save({name:"Упрямство",type:"quirk",costMode:"none"});
 assert.equal(calls[1].body.p_entry_type,"quirk");
});

test("global library accepts negative fixed disadvantage CP cost",async()=>{
 const {api,calls}=harness([{id:"d1"}]);
 await api.save({name:"Дальтонизм",type:"disadvantage",costMode:"fixed",baseCost:-10,maxLevel:1});
 assert.equal(calls[0].body.p_base_cost,-10);
 assert.equal(calls[0].body.p_entry_type,"disadvantage");
});
test("global library rejects non-negative disadvantage and negative advantage CP",async()=>{
 const {api,calls}=harness();
 await assert.rejects(api.save({name:"Недостаток",type:"disadvantage",costMode:"fixed",baseCost:5,maxLevel:1}),TypeError);
 await assert.rejects(api.save({name:"Преимущество",type:"advantage",costMode:"fixed",baseCost:-5,maxLevel:1}),TypeError);
 assert.equal(calls.length,0);
});


test("global library accepts fixed and ranged perk entries", async () => { const {api,calls}=harness([{id:"p"}]); await api.save({name:"Alcohol Tolerance",type:"perk",costMode:"fixed",baseCost:1,maxLevel:1,rulesData:{kind:"perk",modifiable:false}}); assert.equal(calls[0].body.p_entry_type,"perk"); await api.save({name:"Shtick",type:"perk",costMode:"variable",maxLevel:1,rulesData:{kind:"perk",modifiable:false,cost:{type:"range",min:1,max:3}}}); assert.equal(calls[1].body.p_rules_data.cost.max,3); });

test("global library rejects invalid perk cost ranges and per-level mode", async () => { const {api}=harness(); await assert.rejects(api.save({name:"Bad",type:"perk",costMode:"fixed",baseCost:0,maxLevel:1,rulesData:{modifiable:false}})); await assert.rejects(api.save({name:"Bad range",type:"perk",costMode:"variable",maxLevel:1,rulesData:{modifiable:false,cost:{type:"range",min:3,max:1}}})); await assert.rejects(api.save({name:"Bad mode",type:"perk",costMode:"per_level",baseCost:1,maxLevel:2,rulesData:{modifiable:false}})); });

test("global library preserves uncapped per-level and variable entries",async()=>{
 const {api,calls}=harness([{id:"uncapped"}]);
 await api.save({name:"Бесстрашие",type:"advantage",costMode:"per_level",baseCost:2,maxLevel:null,rulesData:{levels:true}});
 assert.equal(calls[0].body.p_max_level,null);
 await api.save({name:"Талант",type:"advantage",costMode:"variable",maxLevel:null,rulesData:{variants:[{cp_value:5},{cp_value:10}]}});
 assert.equal(calls[1].body.p_max_level,null);
 await assert.rejects(api.save({name:"Fixed without cap",type:"advantage",costMode:"fixed",baseCost:5,maxLevel:null}),TypeError);
});
