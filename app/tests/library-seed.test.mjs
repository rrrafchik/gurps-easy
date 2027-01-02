import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { validateLibrarySeed } from "../../scripts/validate-library-seed.mjs";

const valid={
 schema_version:1,
 entries:[{
  name:"Фехтование",name_original:"Sword",entry_type:"skill",summary:"",description:"",
  cost_mode:"none",max_level:1,rules_data:{difficulty:"average",attribute:"dx"},tags:["GURPS 4e"],
  source:"Basic Set: Characters",source_page:"208",translation_credit:"Русское издание"
 }]
};

test("accepts a structurally valid skill seed",()=>assert.deepEqual(validateLibrarySeed(valid),[]));
test("rejects duplicate names within a category",()=>{
 const data=structuredClone(valid);data.entries.push({...data.entries[0],name:" ФЕХТОВАНИЕ "});
 assert.ok(validateLibrarySeed(data).some(error=>error.includes("дубликат")));
});
test("requires source and typed skill mechanics",()=>{
 const data=structuredClone(valid);data.entries[0].source="";delete data.entries[0].rules_data.attribute;
 const errors=validateLibrarySeed(data);
 assert.ok(errors.some(error=>error.includes(".source")));
 assert.ok(errors.some(error=>error.includes("difficulty и attribute")));
});
test("keeps quirk point value negative without treating it as purchase cost",()=>{
 const data=structuredClone(valid);data.entries[0]={...data.entries[0],name:"Упрямство",entry_type:"quirk",rules_data:{cp_value:-1}};
 assert.deepEqual(validateLibrarySeed(data),[]);
 data.entries[0].rules_data.cp_value=1;
 assert.ok(validateLibrarySeed(data).some(error=>error.includes("cp_value=-1")));
});
test("rejects unsupported schema and malformed cost",()=>{
 const data=structuredClone(valid);data.schema_version=2;data.entries[0].cost_mode="fixed";data.entries[0].base_cost=-2;
 const errors=validateLibrarySeed(data);
 assert.ok(errors.some(error=>error.includes("schema_version")));
 assert.ok(errors.some(error=>error.includes("base_cost")));
});

test("accepts negative fixed disadvantage CP cost",()=>{
 const data=structuredClone(valid);data.entries[0]={...data.entries[0],name:"Дальтонизм",name_original:"Colorblindness",entry_type:"disadvantage",cost_mode:"fixed",base_cost:-10,rules_data:{kind:"physical",cp_value:-10}};
 assert.deepEqual(validateLibrarySeed(data),[]);
});
test("rejects positive disadvantage and negative advantage costs",()=>{
 const data=structuredClone(valid);data.entries[0]={...data.entries[0],name:"Недостаток",entry_type:"disadvantage",cost_mode:"fixed",base_cost:10,rules_data:{}};
 assert.ok(validateLibrarySeed(data).some(error=>error.includes("недостаток должен")));
 data.entries[0]={...data.entries[0],name:"Преимущество",entry_type:"advantage",base_cost:-5};
 assert.ok(validateLibrarySeed(data).some(error=>error.includes("преимущество не может")));
});
test("validates variable trait CP variants",()=>{
 const data=structuredClone(valid);data.entries[0]={...data.entries[0],name:"Кодекс чести",entry_type:"disadvantage",cost_mode:"variable",rules_data:{variants:[{name:"Формальный",cp_value:-10}]}};
 assert.deepEqual(validateLibrarySeed(data),[]);
 data.entries[0].rules_data.variants[0].cp_value=10;
 assert.ok(validateLibrarySeed(data).some(error=>error.includes("некорректная стоимость CP")));
});

test("accepts Per and Will as controlling attributes for skills",()=>{
 for(const attribute of ["per","will"]){
  const data=structuredClone(valid);data.entries[0].rules_data.attribute=attribute;
  assert.deepEqual(validateLibrarySeed(data),[]);
 }
});
test("rejects unknown controlling attribute for a skill",()=>{
 const data=structuredClone(valid);data.entries[0].rules_data.attribute="sm";
 assert.ok(validateLibrarySeed(data).some(error=>error.includes("difficulty и attribute")));
});

test("requires a page reference for Basic Set skill entries",()=>{
 const data=structuredClone(valid);data.entries[0].source_page="";
 assert.ok(validateLibrarySeed(data).some(error=>error.includes(".source_page")));
});

test("all checked-in Basic Set seed files satisfy the current import contract",()=>{
 const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"../..");
 const files=[
  "data/reference/gurps4e-advantages-basic-set-seed.json",
  "data/reference/gurps4e-disadvantages-basic-set-seed.json",
  "data/reference/gurps4e-quirks-basic-set-seed.json"
 ];
 for(const file of files){
  const data=JSON.parse(fs.readFileSync(path.join(root,file),"utf8"));
  assert.deepEqual(validateLibrarySeed(data),[],`Seed не прошёл проверку: ${file}`);
 }
});

test("Basic Set advantages added in the 2026-12-31 source pass keep verified prices and page references",()=>{
 const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"../..");
 const data=JSON.parse(fs.readFileSync(path.join(root,"data/reference/gurps4e-advantages-basic-set-seed.json"),"utf8"));
 const byName=new Map(data.entries.map(entry=>[entry.name,entry]));
 for(const [name,cost] of [["Чувство опасности",15],["Сорвиголова",15],["Зрение в темноте",25]]){
  const entry=byName.get(name);
  assert.ok(entry, "Нет записи "+name);
  assert.equal(entry.entry_type,"advantage");
  assert.equal(entry.cost_mode,"fixed");
  assert.equal(entry.base_cost,cost);
  assert.equal(entry.source_page,"47");
 }
});

test("Basic Set healing and Rapier Wit entries preserve verified variants and mechanics",()=>{
 const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"../..");
 const data=JSON.parse(fs.readFileSync(path.join(root,"data/reference/gurps4e-advantages-basic-set-seed.json"),"utf8"));
 const byName=new Map(data.entries.map(entry=>[entry.name,entry]));
 const healing=byName.get("Быстрое заживление");
 assert.ok(healing);
 assert.equal(healing.cost_mode,"variable");
 assert.deepEqual(healing.rules_data.variants.map(item=>[item.cp_value,item.minimum_ht]),[[5,10],[15,12]]);
 assert.equal(healing.source_page,"79");
 const wit=byName.get("Острый язык");
 assert.ok(wit);
 assert.equal(wit.cost_mode,"fixed");
 assert.equal(wit.base_cost,5);
 assert.equal(wit.rules_data.contest.attacker_skill,"public_speaking");
 assert.equal(wit.rules_data.contest.defender_attribute,"will");
 assert.equal(wit.source_page,"79");
});


test("Basic Set advantages batch from printed pages 39-56 preserves the verified mechanics",()=>{
 const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"../..");
 const data=JSON.parse(fs.readFileSync(path.join(root,"data/reference/gurps4e-advantages-basic-set-seed.json"),"utf8"));
 const byOriginal=new Map(data.entries.map(entry=>[entry.name_original,entry]));
 const expected=[
  ["Alternate Identity","39"],["Ambidexterity","39"],["Binding","40"],
  ["Breath-Holding","41"],["Catfall","41"],["Combat Reflexes","43"],
  ["Common Sense","43"],["Discriminatory Hearing","49"],
  ["Discriminatory Smell","49"],["Discriminatory Taste","49"],
  ["Doesn't Breathe","49"],["Doesn't Eat or Drink","50"],
  ["Doesn't Sleep","50"],["Eidetic Memory","51"],
  ["Fearlessness","55"],["Fit","55"],["Flexibility","56"]
 ];
 for(const [name,page] of expected){
  const entry=byOriginal.get(name);
  assert.ok(entry,"Нет записи "+name);
  assert.equal(entry.entry_type,"advantage");
  assert.equal(entry.source_page,page);
 }
 assert.equal(byOriginal.get("Binding").base_cost,2);
 assert.equal(byOriginal.get("Breath-Holding").base_cost,2);
 assert.equal(byOriginal.get("Fearlessness").base_cost,2);
 assert.deepEqual(byOriginal.get("Eidetic Memory").rules_data.variants.map(x=>x.cp_value),[5,10]);
 assert.deepEqual(byOriginal.get("Fit").rules_data.variants.map(x=>x.cp_value),[5,15]);
 assert.deepEqual(byOriginal.get("Flexibility").rules_data.variants.map(x=>x.cp_value),[5,15]);
});


test("allows uncapped per-level advantages without inventing a maximum level",()=>{
 const data=structuredClone(valid);
 data.entries[0]={...data.entries[0],name:"Бесстрашие",name_original:"Fearlessness",entry_type:"advantage",cost_mode:"per_level",base_cost:2,max_level:null,rules_data:{kind:"mental",levels:true}};
 assert.deepEqual(validateLibrarySeed(data),[]);
 data.entries[0].max_level=0;
 assert.ok(validateLibrarySeed(data).some(error=>error.includes(".max_level")));
});


test("Basic Set advantages batch from printed pages 59-60 preserves verified costs and mechanics",()=>{
 const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"../..");
 const data=JSON.parse(fs.readFileSync(path.join(root,"data/reference/gurps4e-advantages-basic-set-seed.json"),"utf8"));
 const byOriginal=new Map(data.entries.map(entry=>[entry.name_original,entry]));
 const expected=[
  ["Hard to Subdue","59"],["Hermaphromorph","59"],["High Manual Dexterity","59"],
  ["High Pain Threshold","59"],["Higher Purpose","59"],["Hyperspectral Vision","60"],
  ["Illuminated","60"],["Improved G-Tolerance","60"],["Indomitable","60"]
 ];
 for(const [name,page] of expected){
  const entry=byOriginal.get(name);
  assert.ok(entry,"Нет записи "+name);
  assert.equal(entry.entry_type,"advantage");
  assert.equal(entry.source_page,page);
 }
 assert.equal(byOriginal.get("Hard to Subdue").base_cost,2);
 assert.equal(byOriginal.get("Hard to Subdue").max_level,null);
 assert.equal(byOriginal.get("High Manual Dexterity").base_cost,5);
 assert.equal(byOriginal.get("High Manual Dexterity").max_level,4);
 assert.equal(byOriginal.get("High Pain Threshold").base_cost,10);
 assert.equal(byOriginal.get("Higher Purpose").base_cost,5);
 assert.equal(byOriginal.get("Hyperspectral Vision").base_cost,25);
 assert.deepEqual(byOriginal.get("Improved G-Tolerance").rules_data.variants.map(x=>x.cp_value),[5,10,15,20,25]);
 assert.equal(byOriginal.get("Indomitable").base_cost,15);
});


test("Basic Set advantages batch from printed pages 61-80 preserves source prices and mechanics",()=>{
 const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"../..");
 const data=JSON.parse(fs.readFileSync(path.join(root,"data/reference/gurps4e-advantages-basic-set-seed.json"),"utf8"));
 const byOriginal=new Map(data.entries.map(entry=>[entry.name_original,entry]));
 const expected=[
  ["No Blood","61"],["No Brain","61"],["No Eyes","61"],["No Head","61"],
  ["No Neck","61"],["No Vitals","61"],["Unliving","61"],["Intuition","63"],
  ["Invisibility","63"],["Pressure Support","77–78"],["Protected Sense","78"],
  ["Psi Static","78"],["Psychometry","78"],["Reawakened","80"],
  ["Recovery","80"],["Reduced Consumption","80"],["Regrowth","80"],
  ["Radiation Tolerance","79"]
 ];
 for(const [name,page] of expected){
  const entry=byOriginal.get(name);
  assert.ok(entry,"Нет записи "+name);
  assert.equal(entry.entry_type,"advantage");
  assert.equal(entry.source_page,page);
 }
 assert.equal(byOriginal.get("No Head").base_cost,7);
 assert.equal(byOriginal.get("Unliving").base_cost,20);
 assert.deepEqual(byOriginal.get("Pressure Support").rules_data.variants.map(x=>x.cp_value),[5,10,15]);
 assert.equal(byOriginal.get("Protected Sense").base_cost,5);
 assert.equal(byOriginal.get("Protected Sense").max_level,null);
 assert.deepEqual(byOriginal.get("Radiation Tolerance").rules_data.variants.map(x=>x.dose_divisor),[2,5,10,20,50,100,200,500,1000]);
 assert.equal(byOriginal.get("Recovery").rules_data.unconscious_recovery_time_divisor,60);
 assert.equal(byOriginal.get("Reduced Consumption").max_level,4);
 assert.equal(byOriginal.get("Regrowth").base_cost,40);
});

test("Basic Set advantages batch from printed pages 65-68 and 77 preserves verified costs and mechanics",()=>{
 const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"../..");
 const data=JSON.parse(fs.readFileSync(path.join(root,"data/reference/gurps4e-advantages-basic-set-seed.json"),"utf8"));
 const byOriginal=new Map(data.entries.map(entry=>[entry.name_original,entry]));
 const expected=[
  ["Language Talent","65"],["Less Sleep","65"],["Lifting ST","65–66"],
  ["Lightning Calculator","66"],["Longevity","66"],["Luck","66"],
  ["Magery","66–67"],["Magic Resistance","67"],["Mana Damper","67"],
  ["Mana Enhancer","68"],["Medium","68"],["Metabolism Control","68"],
  ["Microscopic Vision","68"],["Mimicry","68"],["Power Investiture","77"]
 ];
 for(const [name,page] of expected){
  const entry=byOriginal.get(name);
  assert.ok(entry,"Нет записи "+name);
  assert.equal(entry.entry_type,"advantage");
  assert.equal(entry.source_page,page);
 }
 assert.equal(byOriginal.get("Less Sleep").base_cost,2);
 assert.equal(byOriginal.get("Less Sleep").max_level,4);
 assert.equal(byOriginal.get("Lifting ST").base_cost,3);
 assert.equal(byOriginal.get("Lifting ST").max_level,null);
 assert.deepEqual(byOriginal.get("Lightning Calculator").rules_data.variants.map(x=>x.cp_value),[2,5]);
 assert.deepEqual(byOriginal.get("Luck").rules_data.variants.map(x=>x.cp_value),[15,30,60]);
 assert.equal(byOriginal.get("Magery").rules_data.variants[0].cp_value,5);
 assert.equal(byOriginal.get("Magic Resistance").base_cost,2);
 assert.equal(byOriginal.get("Mana Damper").max_level,3);
 assert.equal(byOriginal.get("Mana Enhancer").max_level,2);
 assert.equal(byOriginal.get("Medium").base_cost,10);
 assert.equal(byOriginal.get("Metabolism Control").base_cost,5);
 assert.equal(byOriginal.get("Microscopic Vision").base_cost,5);
 assert.equal(byOriginal.get("Mimicry").base_cost,10);
 assert.equal(byOriginal.get("Power Investiture").base_cost,10);
});

test("Basic Set advantages batch from printed pages 69-75 preserves verified mechanics",()=>{
 const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"../..");
 const data=JSON.parse(fs.readFileSync(path.join(root,"data/reference/gurps4e-advantages-basic-set-seed.json"),"utf8"));
 const byOriginal=new Map(data.entries.map(entry=>[entry.name_original,entry]));
 const expected=[
  ["Mind Probe","69"],["Mind Reading","69–70"],["Mind Shield","70"],
  ["Mindlink","70–71"],["Nictitating Membrane","71"],["Night Vision","71"],
  ["Oracle","72"],["Parabolic Hearing","72"],["Payload","74"],
  ["Penetrating Vision","74"],["Perfect Balance","74"],["Peripheral Vision","74–75"],
  ["Plant Empathy","75"]
 ];
 for(const [name,page] of expected){
  const entry=byOriginal.get(name);
  assert.ok(entry,"Нет записи "+name);
  assert.equal(entry.entry_type,"advantage");
  assert.equal(entry.source_page,page);
 }
 assert.equal(byOriginal.get("Mind Probe").base_cost,20);
 assert.equal(byOriginal.get("Mind Reading").base_cost,30);
 assert.equal(byOriginal.get("Mind Shield").base_cost,4);
 assert.equal(byOriginal.get("Mindlink").cost_mode,"variable");
 assert.equal(byOriginal.get("Night Vision").max_level,9);
 assert.equal(byOriginal.get("Parabolic Hearing").base_cost,4);
 assert.equal(byOriginal.get("Payload").base_cost,1);
 assert.equal(byOriginal.get("Penetrating Vision").base_cost,10);
 assert.equal(byOriginal.get("Perfect Balance").base_cost,15);
 assert.equal(byOriginal.get("Peripheral Vision").base_cost,15);
 assert.equal(byOriginal.get("Plant Empathy").base_cost,5);
});


test("Basic Set advantages batch from printed pages 77-89 preserves verified costs and prerequisites",()=>{
 const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"../..");
 const data=JSON.parse(fs.readFileSync(path.join(root,"data/reference/gurps4e-advantages-basic-set-seed.json"),"utf8"));
 const byOriginal=new Map(data.entries.map(entry=>[entry.name_original,entry]));
 const expected=[["Precognition","77"],["Puppet","78"],["Racial Memory","78"],["Sealed","82"],["Super Luck","89"]];
 for(const [name,page] of expected){
  const entry=byOriginal.get(name);
  assert.ok(entry,"Нет записи "+name);
  assert.equal(entry.entry_type,"advantage");
  assert.equal(entry.source_page,page);
 }
 assert.equal(byOriginal.get("Precognition").base_cost,25);
 assert.equal(byOriginal.get("Precognition").rules_data.deliberate_use.iq_modifier,-8);
 assert.deepEqual(byOriginal.get("Puppet").rules_data.variants.map(x=>x.cp_value),[5,10]);
 assert.deepEqual(byOriginal.get("Racial Memory").rules_data.variants.map(x=>x.cp_value),[15,40]);
 assert.equal(byOriginal.get("Sealed").base_cost,15);
 assert.equal(byOriginal.get("Super Luck").base_cost,100);
});


test("Basic Set advantages batch from printed pages 92-97 preserves verified costs and variants",()=>{
 const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"../..");
 const data=JSON.parse(fs.readFileSync(path.join(root,"data/reference/gurps4e-advantages-basic-set-seed.json"),"utf8"));
 const byOriginal=new Map(data.entries.map(entry=>[entry.name_original,entry]));
 const expected=[["Telescopic Vision","92"],["Temperature Tolerance","93"],["Temporal Inertia","93"],["Tenure","93"],["Terrain Adaptation","93"],["Ultrahearing","94"],["Ultrasonic Speech","94"],["Ultravision","94"],["Unaging","95"],["Unfazeable","95"],["Universal Digestion","95"],["Vacuum Support","96"],["Versatile","96"],["Voice","97"],["Walk on Air","97"],["Walk on Liquid","97"]];
 for(const [name,page] of expected){const entry=byOriginal.get(name);assert.ok(entry,"Нет записи "+name);assert.equal(entry.entry_type,"advantage");assert.equal(entry.source_page,page);}
 assert.equal(byOriginal.get("Telescopic Vision").base_cost,5);
 assert.equal(byOriginal.get("Temperature Tolerance").base_cost,1);
 assert.equal(byOriginal.get("Temporal Inertia").base_cost,15);
 assert.equal(byOriginal.get("Tenure").base_cost,5);
 assert.deepEqual(byOriginal.get("Terrain Adaptation").rules_data.variants.map(x=>x.cp_value),[0,5]);
 assert.deepEqual(byOriginal.get("Ultrahearing").rules_data.variants.map(x=>x.cp_value),[0,5]);
 assert.deepEqual(byOriginal.get("Ultrasonic Speech").rules_data.variants.map(x=>x.cp_value),[0,10]);
 assert.deepEqual(byOriginal.get("Ultravision").rules_data.variants.map(x=>x.cp_value),[0,10]);
 assert.equal(byOriginal.get("Unaging").base_cost,15);
 assert.equal(byOriginal.get("Unfazeable").base_cost,15);
 assert.equal(byOriginal.get("Universal Digestion").base_cost,5);
 assert.equal(byOriginal.get("Vacuum Support").base_cost,5);
 assert.equal(byOriginal.get("Versatile").base_cost,5);
 assert.equal(byOriginal.get("Voice").base_cost,10);
 assert.equal(byOriginal.get("Walk on Air").base_cost,20);
 assert.equal(byOriginal.get("Walk on Liquid").base_cost,15);
});


test("Basic Set advantages from printed pages 90-94 preserve Talent, Teeth, True Faith and Trained by a Master",()=>{
 const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"../..");
 const data=JSON.parse(fs.readFileSync(path.join(root,"data/reference/gurps4e-advantages-basic-set-seed.json"),"utf8"));
 const byOriginal=new Map(data.entries.map(entry=>[entry.name_original,entry]));
 for(const [name,page] of [["Talent","90–91"],["Teeth","91"],["True Faith","94"],["Trained by a Master","93"]]){
  const entry=byOriginal.get(name);assert.ok(entry,"Нет записи "+name);assert.equal(entry.source_page,page);
 }
 assert.deepEqual(byOriginal.get("Talent").rules_data.variants.map(x=>x.cp_per_level),[5,10,15]);
 assert.deepEqual(byOriginal.get("Teeth").rules_data.variants.map(x=>x.cp_value),[0,1,1,2]);
 assert.equal(byOriginal.get("True Faith").base_cost,15);
 assert.equal(byOriginal.get("Trained by a Master").base_cost,30);
});


test("validates Talent variants using positive CP-per-level costs", () => {
  const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"../..");
  const data=JSON.parse(fs.readFileSync(path.join(root,"data/reference/gurps4e-advantages-basic-set-seed.json"),"utf8"));
  const talent=data.entries.find(entry=>entry.name==="Талант");
  assert.ok(talent);
  assert.deepEqual(talent.rules_data.variants.map(variant=>variant.cp_per_level),[5,10,15]);
  assert.equal(validateLibrarySeed(data).some(error=>error.includes("entries[109].rules_data.variants")),false);
});


test("rejects variable traits without an explicit cost model",()=>{
 const data=structuredClone(valid);
 data.entries[0]={...data.entries[0],entry_type:"disadvantage",name:"Неясная цена",name_original:"Unclear Cost",cost_mode:"variable",rules_data:{}};
 assert.ok(validateLibrarySeed(data).some(error=>error.includes("variable требует ровно одну явную модель")));
});
test("accepts Chummy discrete level options as a variable cost model",()=>{
 const data=structuredClone(valid);
 data.entries[0]={...data.entries[0],entry_type:"disadvantage",name:"Общительный",name_original:"Chummy",cost_mode:"variable",rules_data:{levels:true,level_options:[{level:1,cp_value:-5},{level:2,cp_value:-10}]}};
 assert.deepEqual(validateLibrarySeed(data),[]);
});
test("accepts Dread parameterized distance formula metadata",()=>{
 const data=structuredClone(valid);
 data.entries[0]={...data.entries[0],entry_type:"disadvantage",name:"Боязнь",name_original:"Dread",cost_mode:"variable",rules_data:{distance_yards:{min:1,max:11},rarity_multiplier_reference:"Weakness"}};
 assert.deepEqual(validateLibrarySeed(data),[]);
});
test("detects duplicate canonical English identities even when Russian names differ",()=>{
 const data=structuredClone(valid);
 data.entries.push({...data.entries[0],name:"Другое название"});
 assert.ok(validateLibrarySeed(data).some(error=>error.includes("дубликат канонического имени")));
});
