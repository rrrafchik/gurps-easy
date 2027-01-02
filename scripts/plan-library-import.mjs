import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { validateLibrarySeed } from "./validate-library-seed.mjs";

const MAX_BYTES=10*1024*1024;
const readJson=file=>{
 const resolved=path.resolve(file),stat=fs.statSync(resolved);
 if(stat.size>MAX_BYTES) throw new Error(`Файл ${file} превышает 10 МБ`);
 return JSON.parse(fs.readFileSync(resolved,"utf8"));
};
const canonical=value=>Array.isArray(value)?value.map(canonical):value&&typeof value==="object"?Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])])):value;
const signature=row=>JSON.stringify({
 entry_type:row.entry_type,summary:row.summary||"",description:row.description||"",
 cost_mode:row.cost_mode,base_cost:row.base_cost??null,max_level:row.max_level,
 rules_data:canonical(row.rules_data||{}),tags:[...(row.tags||[])].sort(),
 source:row.source||"",source_page:row.source_page||"",translation_credit:row.translation_credit||"",license_note:row.license_note||""
});
const SIGNATURE_FIELDS=["entry_type","summary","description","cost_mode","base_cost","max_level","rules_data","tags","source","source_page","translation_credit","license_note"];
const normalizedField=(row,key)=>{
 if(key==="summary"||key==="description"||key==="source"||key==="translation_credit"||key==="license_note")return row[key]||"";
 if(key==="base_cost")return row[key]??null;
 if(key==="rules_data")return canonical(row[key]||{});
 if(key==="tags")return [...(row[key]||[])].sort();
 return row[key];
};
const diffFields=(left,right)=>SIGNATURE_FIELDS.filter(key=>JSON.stringify(normalizedField(left,key))!==JSON.stringify(normalizedField(right,key)));
export function createImportPlan(seed,existing=[]) {
 const errors=validateLibrarySeed(seed);
 if(!Array.isArray(existing)) return {valid:false,errors:["existing: ожидается массив"],summary:{insert:0,unchanged:0,conflict:0},items:[]};
 if(errors.length) return {valid:false,errors,summary:{insert:0,unchanged:0,conflict:0},items:[]};
 const identity=row=>String(row.entry_type)+":"+String(row.name_original||"").trim().toLocaleLowerCase("en-US");
 const index=new Map();
 for(const row of existing){
  const key=identity(row);
  if(!row.name_original||!String(row.name_original).trim())continue;
  if(!index.has(key))index.set(key,[]);
  index.get(key).push(row);
 }
 const seen=new Set();
 const items=seed.entries.map(entry=>{
  const key=identity(entry);
  if(seen.has(key))return {action:"conflict",key,entry,reason:"duplicate_seed_identity",existing:[]};
  seen.add(key);
  const matches=index.get(key)||[];
  if(!matches.length)return {action:"insert",key,entry};
  if(matches.length>1)return {action:"conflict",key,entry,reason:"duplicate_existing_identity",existing:matches.map(row=>({id:row.id,name:row.name,name_original:row.name_original,source:row.source,source_page:row.source_page}))};
  const current=matches[0];
  if(signature(current)===signature(entry)){
   if(String(current.name||"").trim()!==String(entry.name||"").trim())return {action:"update",key,entry,reason:"display_name_changed",existing:{id:current.id,name:current.name,name_original:current.name_original}};
   return {action:"unchanged",key,entry};
  }
  return {action:"conflict",key,entry,reason:"content_mismatch",changed_fields:diffFields(current,entry),existing:[{id:current.id,name:current.name,name_original:current.name_original,source:current.source,source_page:current.source_page}]};
 });
 return {valid:true,errors:[],summary:{
  insert:items.filter(x=>x.action==="insert").length,
  unchanged:items.filter(x=>x.action==="unchanged").length,
  update:items.filter(x=>x.action==="update").length,
  conflict:items.filter(x=>x.action==="conflict").length
 },items};
}
function main(){
 const args=process.argv.slice(2),seedFile=args.find(x=>!x.startsWith("--"));
 const option=name=>{const i=args.indexOf(name);return i>=0?args[i+1]:null;};
 if(!seedFile||args.includes("--apply")){
  process.stderr.write("Использование: node scripts/plan-library-import.mjs <seed.json> [--existing export.json] [--out plan.json]\\nИмпорт в БД намеренно не выполняется этой командой.\\n");
  process.exitCode=2;return;
 }
 const seed=readJson(seedFile),existingFile=option("--existing"),outFile=option("--out");
 const existing=existingFile?readJson(existingFile):[];
 if(!Array.isArray(existing))throw new Error("--existing должен содержать массив записей из global_library_entries");
 const plan=createImportPlan(seed,existing);
 if(outFile)fs.writeFileSync(path.resolve(outFile),JSON.stringify(plan,null,2)+"\\n","utf8");
 process.stdout.write(JSON.stringify({valid:plan.valid,errors:plan.errors,summary:plan.summary,out:outFile||null},null,2)+"\\n");
 if(!plan.valid)process.exitCode=1;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href)main();
