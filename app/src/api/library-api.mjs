function clean(value,max,label,{required=false}={}) {
 const text=String(value??"").trim();
 if(required&&!text) throw new TypeError(`Укажите ${label}.`);
 if(text.length>max) throw new TypeError(`${label}: максимум ${max} символов.`);
 return text;
}
export function createLibraryApi(http,session) {
 const run=request=>session.requestWithAuth(request);
 const rpc=(name,body)=>run(()=>http.post(`/rest/v1/rpc/${name}`,body));
 return Object.freeze({
  async list({type=null,search="",includeArchived=false}={}) {
   if(type!==null&&!["skill","advantage","disadvantage","perk","quirk","technique","spell","equipment","template","other"].includes(type)) throw new TypeError("Неизвестная категория библиотеки.");
   const rows=await rpc("list_global_library_entries",{p_entry_type:type,p_search:clean(search,120,"Поиск"),p_include_archived:Boolean(includeArchived)});
   return Array.isArray(rows)?rows:[];
  },
  async save(entry={}) {
   const types=["skill","advantage","disadvantage","perk","quirk","technique","spell","equipment","template","other"];
   const modes=["none","fixed","per_level","variable"];
   const name=clean(entry.name,160,"Название",{required:true});
   const description=clean(entry.description,20000,"Описание");
   const summary=clean(entry.summary,2000,"Краткое описание");
   const type=entry.type||"other",mode=entry.costMode||"none";
   if(!types.includes(type)||!modes.includes(mode)) throw new TypeError("Некорректная категория или модель стоимости.");
   const baseCost=mode==="fixed"||mode==="per_level"?Number(entry.baseCost):null;
   const maxLevel=entry.maxLevel===null?null:Number(entry.maxLevel||1);
   if((baseCost!==null&&(!Number.isInteger(baseCost)
       ||baseCost<(type==="disadvantage"?-10000:0)
       ||baseCost>(type==="disadvantage"?0:10000)))
     ||(type==="disadvantage"&&baseCost!==null&&baseCost>=0)
     ||(type==="advantage"&&baseCost!==null&&baseCost<0)
     ||!(maxLevel===null?["per_level","variable"].includes(mode):Number.isInteger(maxLevel)&&maxLevel>=1&&maxLevel<=1000)||(mode==="fixed"&&maxLevel!==1)) throw new TypeError("Проверьте стоимость и максимальный уровень.");
   if(type==="perk"){
    if(mode==="per_level"||mode==="none"||maxLevel!==1||entry.rulesData?.modifiable!==false) throw new TypeError("Перк должен иметь один уровень, не допускать модификаторов и иметь фиксированную или переменную стоимость.");
    if(mode==="fixed"&&(baseCost===null||baseCost<1)) throw new TypeError("Фиксированный перк должен стоить не менее 1 CP.");
    if(mode==="variable"){
     const cost=entry.rulesData?.cost;
     if(!cost||cost.type!=="range"||!Number.isInteger(cost.min)||!Number.isInteger(cost.max)||cost.min<1||cost.max<cost.min||cost.max>1000) throw new TypeError("Для перка укажите корректный диапазон CP от 1 до 1000.");
    }
   }
   const tags=String(entry.tags||"").split(",").map(x=>x.trim()).filter(Boolean);
   if(tags.length>50) throw new TypeError("Не более 50 тегов.");
   return rpc("save_global_library_entry",{
    p_entry_id:entry.id||null,p_entry_type:type,p_name:name,p_name_original:clean(entry.originalName,160,"Оригинальное название"),
    p_summary:summary,p_description:description,p_cost_mode:mode,p_base_cost:baseCost,p_max_level:maxLevel,
    p_rules_data:entry.rulesData&&typeof entry.rulesData==="object"?entry.rulesData:{},p_tags:tags,
    p_source:clean(entry.source,300,"Источник"),p_source_page:clean(entry.sourcePage,100,"Страница"),
    p_translation_credit:clean(entry.translationCredit,300,"Перевод"),p_license_note:clean(entry.licenseNote,1000,"Лицензия/разрешение"),
    p_archived:Boolean(entry.archived)
   });
  }
 });
}
