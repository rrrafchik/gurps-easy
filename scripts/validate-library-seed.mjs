import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const TYPES=new Set(["skill","advantage","disadvantage","perk","quirk","technique","spell","equipment","template","other"]);
const COST_MODES=new Set(["none","fixed","per_level","variable"]);
const MAX_FILE_BYTES=10*1024*1024;

export function validateLibrarySeed(data,{maxEntries=10000}={}) {
 const errors=[];
 if(!data||typeof data!=="object"||Array.isArray(data)) return ["root: ожидается JSON-объект"];
 if(data.schema_version!==1) errors.push("schema_version: поддерживается только версия 1");
 if(!Array.isArray(data.entries)) return [...errors,"entries: ожидается массив"];
 if(data.entries.length>maxEntries) errors.push(`entries: превышен лимит ${maxEntries}`);
 const seen=new Set();
 data.entries.forEach((entry,index)=>{
  const at=`entries[${index}]`;
  if(!entry||typeof entry!=="object"||Array.isArray(entry)){errors.push(`${at}: ожидается объект`);return;}
  const name=typeof entry.name==="string"?entry.name.trim():"";
  if(!name||name.length>160) errors.push(`${at}.name: требуется 1–160 символов`);
  const type=entry.entry_type;
  if(!TYPES.has(type)) errors.push(`${at}.entry_type: неизвестная категория`);
  const original=typeof entry.name_original==="string"?entry.name_original.trim():"";
  const key=`${type}:${original.toLocaleLowerCase("en-US")}`;
  if(original&&seen.has(key)) errors.push(`${at}: дубликат канонического имени ${original}`); else if(original) seen.add(key);
  if(typeof entry.name_original!=="string"||entry.name_original.length>160) errors.push(`${at}.name_original: требуется строка до 160 символов`);
  for(const field of ["summary","description"]) if(typeof entry[field]!=="string"||entry[field].length>(field==="summary"?2000:20000)) errors.push(`${at}.${field}: некорректная строка`);
  if(!COST_MODES.has(entry.cost_mode)) errors.push(`${at}.cost_mode: неизвестная модель стоимости`);
  if(["fixed","per_level"].includes(entry.cost_mode)&&(!Number.isInteger(entry.base_cost)||entry.base_cost>(type==="disadvantage"?0:10000)||entry.base_cost<(type==="disadvantage"?-10000:0))) errors.push(`${at}.base_cost: некорректная стоимость для категории ${type}`);
  if(["none","variable"].includes(entry.cost_mode)&&entry.base_cost!==undefined&&entry.base_cost!==null) errors.push(`${at}.base_cost: должен отсутствовать для этой модели`);
  if(entry.max_level!==null&&(!Number.isInteger(entry.max_level)||entry.max_level<1||entry.max_level>1000)) errors.push(`${at}.max_level: требуется null (без заданного предела) или целое число 1–1000`);
  if(entry.cost_mode==="fixed"&&entry.max_level!==1) errors.push(`${at}.max_level: fixed требует уровень 1`);
  if(!entry.rules_data||typeof entry.rules_data!=="object"||Array.isArray(entry.rules_data)) errors.push(`${at}.rules_data: требуется объект`);
  if(!Array.isArray(entry.tags)||entry.tags.length>50||entry.tags.some(t=>typeof t!=="string"||t.length>80)) errors.push(`${at}.tags: требуется массив до 50 строк`);
  if(typeof entry.source!=="string"||!entry.source.trim()||entry.source.length>300) errors.push(`${at}.source: обязателен источник до 300 символов`);
  if(typeof entry.source_page!=="string"||entry.source_page.length>100) errors.push(`${at}.source_page: требуется строка до 100 символов`);
  if(typeof entry.translation_credit!=="string"||entry.translation_credit.length>300) errors.push(`${at}.translation_credit: требуется строка до 300 символов`);
  if(entry.license_note!==undefined&&(typeof entry.license_note!=="string"||entry.license_note.length>1000)) errors.push(`${at}.license_note: строка до 1000 символов`);
  if(type==="disadvantage"&&["fixed","per_level"].includes(entry.cost_mode)&&entry.base_cost>=0) errors.push(`${at}.base_cost: недостаток должен иметь отрицательную стоимость CP`);
  if(type==="advantage"&&["fixed","per_level"].includes(entry.cost_mode)&&entry.base_cost<0) errors.push(`${at}.base_cost: преимущество не может иметь отрицательную стоимость CP`);
  if(["advantage","disadvantage"].includes(type)&&entry.cost_mode==="variable"){
   const rules=entry.rules_data||{};
   const variants=Array.isArray(rules.variants)?rules.variants:null;
   const levelOptions=Array.isArray(rules.level_options)?rules.level_options:null;
   const hasFormula=(type==="disadvantage"&&rules.distance_yards&&Number.isInteger(rules.distance_yards.min)&&Number.isInteger(rules.distance_yards.max)&&rules.distance_yards.max>=rules.distance_yards.min&&typeof rules.rarity_multiplier_reference==="string")||(type==="advantage"&&Array.isArray(rules.cost_factors)&&rules.cost_factors.length>0)||(type==="advantage"&&Array.isArray(rules.group_costs)&&rules.group_costs.length>0);
   const hasEnumerated=variants&&variants.length>0;
   const hasLevels=rules.levels===true&&levelOptions&&levelOptions.length>0;
   if([hasFormula,hasEnumerated,hasLevels].filter(Boolean).length!==1) errors.push(`${at}.rules_data: variable требует ровно одну явную модель — variants, level_options или проверяемую формулу`);
   if(variants) variants.forEach((variant,i)=>{
    const perLevel=type==="advantage"&&rules.levels===true&&variant?.cp_per_level!==undefined;
    const value=perLevel?variant.cp_per_level:(type==="disadvantage"?variant?.cp_value:(variant?.cp_value??variant?.cost));
    if(!Number.isInteger(value)||(type==="disadvantage"?value>=0:value<0)||(perLevel&&value<1)) errors.push(`${at}.rules_data.variants[${i}]: некорректная стоимость CP`);
   });
   if(levelOptions) levelOptions.forEach((option,i)=>{
    if(!Number.isInteger(option?.level)||option.level<1||!Number.isInteger(option?.cp_value)||(type==="disadvantage"?option.cp_value>=0:option.cp_value<0)) errors.push(`${at}.rules_data.level_options[${i}]: некорректный уровень или стоимость CP`);
   });
  }
  if(type==="perk"){
   if(entry.cost_mode==="fixed"&&(entry.base_cost<1||entry.max_level!==1)) errors.push(`${at}: фиксированный перк требует положительную стоимость и max_level=1`);
   if(entry.cost_mode==="per_level"||entry.cost_mode==="none") errors.push(`${at}: перк должен иметь фиксированную или переменную стоимость`);
   if(entry.cost_mode==="variable"){
    const cost=entry.rules_data?.cost;
    if(!cost||cost.type!=="range"||!Number.isInteger(cost.min)||!Number.isInteger(cost.max)||cost.min<1||cost.max<cost.min||cost.max>1000) errors.push(`${at}.rules_data.cost: требуется диапазон CP от 1 до 1000`);
   }
   if(entry.rules_data?.modifiable!==false) errors.push(`${at}.rules_data.modifiable: должно быть false`);
  }
  if(type==="quirk"&&entry.rules_data?.cp_value!==-1) errors.push(`${at}: причуда GURPS 4e должна сохранять cp_value=-1`);
  if(type==="skill"&&(!["easy","average","hard","very_hard"].includes(entry.rules_data?.difficulty)||!["st","dx","iq","ht","per","will"].includes(entry.rules_data?.attribute))) errors.push(`${at}: навык требует difficulty и attribute`);
  if(type==="skill"&&!entry.source_page.trim()) errors.push(`${at}.source_page: для навыка обязательна страница источника`);
 });
 return errors;
}

function main() {
 const args=process.argv.slice(2),dryRun=args.includes("--dry-run");
 const file=args.find(arg=>!arg.startsWith("--"));
 if(!file){process.stderr.write("Использование: node scripts/validate-library-seed.mjs <seed.json> [--dry-run]\\n");process.exitCode=2;return;}
 const resolved=path.resolve(file),stat=fs.statSync(resolved);
 if(stat.size>MAX_FILE_BYTES) throw new Error("Файл превышает лимит 10 МБ");
 const data=JSON.parse(fs.readFileSync(resolved,"utf8"));
 const errors=validateLibrarySeed(data);
 if(errors.length){process.stderr.write(errors.join("\\n")+"\\n");process.exitCode=1;return;}
 process.stdout.write(`Проверка пройдена: ${data.entries.length} записей. ${dryRun?"Dry-run: база не изменялась.":"Это только проверка файла; импорт в БД не выполняется."}\\n`);
}
if(process.argv[1] && import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href) main();
