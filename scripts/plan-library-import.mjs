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
 entry_type:row.entry_type,name:String(row.name||"").trim().toLocaleLowerCase("ru"),
 name_original:row.name_original||"",summary:row.summary||"",description:row.description||"",
 cost_mode:row.cost_mode,base_cost:row.base_cost??null,max_level:row.max_level,
 rules_data:canonical(row.rules_data||{}),tags:[...(row.tags||[])].sort(),
 source:row.source||"",source_page:row.source_page||"",translation_credit:row.translation_credit||"",license_note:row.license_note||""
});
export function createImportPlan(seed,existing=[]) {
 const errors=validateLibrarySeed(seed);
 if(!Array.isArray(existing)) return {valid:false,errors:["existing: ожидается массив"],summary:{insert:0,unchanged:0,conflict:0},items:[]};
 if(errors.length) return {valid:false,errors,summary:{insert:0,unchanged:0,conflict:0},items:[]};
 const index=new Map();
 for(const row of existing){
  const key=`${row.entry_type}:${String(row.name||"").trim().toLocaleLowerCase("ru")}`;
  if(!index.has(key))index.set(key,[]);
  index.get(key).push(row);
 }
 const items=seed.entries.map(entry=>{
  const key=`${entry.entry_type}:${entry.name.trim().toLocaleLowerCase("ru")}`;
  const matches=index.get(key)||[];
  if(!matches.length)return {action:"insert",key,entry};
  if(matches.length===1&&signature(matches[0])===signature(entry))return {action:"unchanged",key,entry};
  return {action:"conflict",key,entry,existing:matches.map(row=>({id:row.id,name:row.name,source:row.source,source_page:row.source_page}))};
 });
 return {valid:true,errors:[],summary:{
  insert:items.filter(x=>x.action==="insert").length,
  unchanged:items.filter(x=>x.action==="unchanged").length,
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
