import test from "node:test";
import assert from "node:assert/strict";
import { createImportPlan } from "../../scripts/plan-library-import.mjs";

const entry={
 name:"Дальтонизм",name_original:"Colorblindness",entry_type:"disadvantage",
 summary:"",description:"",cost_mode:"fixed",base_cost:-10,max_level:1,
 rules_data:{kind:"physical",cp_value:-10},tags:["зрение"],
 source:"GURPS Basic Set: Characters",source_page:"127",translation_credit:"Русское издание"
};
const seed={schema_version:1,entries:[entry]};

test("plans new library records without writing to a database",()=>{
 const plan=createImportPlan(seed);
 assert.deepEqual(plan.summary,{insert:1,unchanged:0,update:0,conflict:0});
 assert.equal(plan.items[0].action,"insert");
});
test("marks identical existing records unchanged for repeatable imports",()=>{
 const plan=createImportPlan(seed,[{...entry,id:"existing-id"}]);
 assert.deepEqual(plan.summary,{insert:0,unchanged:1,update:0,conflict:0});
 assert.equal(plan.items[0].action,"unchanged");
});
test("reports same-name records with different mechanics as conflicts",()=>{
 const plan=createImportPlan(seed,[{...entry,id:"existing-id",base_cost:-5}]);
 assert.deepEqual(plan.summary,{insert:0,unchanged:0,update:0,conflict:1});
 assert.equal(plan.items[0].action,"conflict");
 assert.equal(plan.items[0].existing[0].id,"existing-id");
});
test("invalid seed produces no import actions",()=>{
 const plan=createImportPlan({...seed,entries:[{...entry,base_cost:5}]});
 assert.equal(plan.valid,false);
 assert.equal(plan.items.length,0);
});

test("compares nested rules_data independent of JSON object key order",()=>{
 const reordered={...entry,rules_data:{cp_value:-10,kind:"physical"}};
 const plan=createImportPlan(seed,[{...reordered,id:"existing-id"}]);
 assert.equal(plan.items[0].action,"unchanged");
});
test("duplicate existing keys are reported as conflicts, never silently accepted",()=>{
 const plan=createImportPlan(seed,[
  {...entry,id:"one"},
  {...entry,id:"two",summary:"different"}
 ]);
 assert.equal(plan.items[0].action,"conflict");
 assert.equal(plan.summary.conflict,1);
});


test("matches records by canonical English name when Russian display name changes",()=>{
 const existing={...entry,name:"Слепота к цветам",id:"existing-id"};
 const plan=createImportPlan(seed,[existing]);
 assert.equal(plan.items[0].action,"update");
 assert.equal(plan.items[0].reason,"display_name_changed");
 assert.deepEqual(plan.summary,{insert:0,unchanged:0,update:1,conflict:0});
});
test("does not create an insert when canonical English identity matches but content differs",()=>{
 const existing={...entry,name:"Дальтонизм",id:"existing-id",base_cost:-5};
 const plan=createImportPlan(seed,[existing]);
 assert.equal(plan.items[0].action,"conflict");
 assert.equal(plan.items[0].reason,"content_mismatch");
 assert.equal(plan.summary.insert,0);
});
test("reports duplicate English identities in existing data as conflicts",()=>{
 const plan=createImportPlan(seed,[{...entry,id:"one"},{...entry,id:"two"}]);
 assert.equal(plan.items[0].action,"conflict");
 assert.equal(plan.items[0].reason,"duplicate_existing_identity");
 assert.equal(plan.summary.conflict,1);
});
test("does not match different English entries that share a Russian display name",()=>{
 const other={...entry,name_original:"Different Trait",id:"other-id"};
 const plan=createImportPlan(seed,[other]);
 assert.equal(plan.items[0].action,"insert");
 assert.equal(plan.summary.insert,1);
});


test("reports exact fields for content conflicts",()=>{
 const existing={...entry,name:"Дальтонизм",id:"existing-id",base_cost:-5};
 const plan=createImportPlan(seed,[existing]);
 assert.equal(plan.items[0].reason,"content_mismatch");
 assert.deepEqual(plan.items[0].changed_fields,["base_cost"]);
});
