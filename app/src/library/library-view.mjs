import { button, card, el, field, notice, selectField } from "../core/dom.mjs";

const TYPES=[["","Все категории"],["skill","Навыки"],["advantage","Преимущества"],["disadvantage","Недостатки"],["quirk","Причуды"],["perk","Перки"],["technique","Техники"],["spell","Заклинания"],["equipment","Снаряжение"],["template","Шаблоны"],["other","Прочее"]];
const LABELS=Object.fromEntries(TYPES);

const RULE_LABELS={kind:"Тип",levels:"Есть уровни",level_unit:"Шаг уровня",cp_value:"Стоимость",cp_value_options:"Варианты стоимости",attribute:"Базовая характеристика",difficulty:"Сложность",default:"Значение по умолчанию",effect:"Эффект",notes:"Примечания",variants:"Варианты",requires_build:"Требует настройки",cost_factors:"Факторы стоимости",selectable_senses:"Выбираемые чувства",mutually_exclusive:"Несовместимо с",requires_custom_description:"Требует собственного описания"};
const ATTRIBUTE_LABELS={st:"Сила (ST)",dx:"Ловкость (DX)",iq:"Интеллект (IQ)",ht:"Здоровье (HT)",per:"Восприятие (Per)",will:"Сила воли (Will)"};
const DIFFICULTY_LABELS={easy:"Лёгкий",average:"Средний",hard:"Сложный",very_hard:"Очень сложный"};
function formatRuleValue(key,value){
 if(typeof value==="boolean")return value?"Да":"Нет";
 if(Array.isArray(value))return value.map(item=>typeof item==="object"?Object.entries(item).map(([k,v])=>`${RULE_LABELS[k]||k}: ${formatRuleValue(k,v)}`).join(", "):String(item)).join("; ");
 if(value&&typeof value==="object")return Object.entries(value).map(([k,v])=>`${RULE_LABELS[k]||k}: ${formatRuleValue(k,v)}`).join("; ");
 if(key==="attribute")return ATTRIBUTE_LABELS[value]||String(value);
 if(key==="difficulty")return DIFFICULTY_LABELS[value]||String(value);
 if(key==="kind")return ({physical:"Физическое",mental:"Ментальное",social:"Социальное",supernatural:"Сверхъестественное"})[value]||String(value);
 return String(value);
}
function appendRulesData(parent,data){
 if(!data||typeof data!=="object"||!Object.keys(data).length)return;
 const section=el("section","library-rules-data");section.append(el("h4","","Параметры по правилам"));
 const list=el("dl","library-rules-list");
 for(const [key,value] of Object.entries(data)){list.append(el("dt","",RULE_LABELS[key]||key.replaceAll("_"," ")),el("dd","",formatRuleValue(key,value)));}
 section.append(list);parent.append(section);
}

export function createLibraryRenderer({root,libraryApi,session}) {
 return async function renderLibrary() {
  const panel=card("Общая библиотека GURPS","Материалы доступны всем кампаниям. Homebrew-записи видны всем пользователям.");
  root.replaceChildren(panel);
  const controls=el("section","library-controls");
  const search=field(controls,"librarySearch","Поиск по названию и тегам",{required:false,maxLength:120});
  const type=selectField(controls,"libraryType","Категория",TYPES);
  const archivedLabel=el("label","library-archived-filter");
  const showArchived=el("input");showArchived.type="checkbox";
  archivedLabel.append(showArchived,el("span","","Показывать архивные Homebrew-записи"));
  controls.append(archivedLabel);
  const status=el("p","campaign-status","");
  const results=el("div","library-results");
  panel.append(controls,status,results);
  let editingEntryId=null;
  let editingEntryArchived=false;
  let renderSequence=0;
  let searchTimer=null;
  const render=async()=>{
   const sequence=++renderSequence;
   results.replaceChildren(el("p","campaign-status","Загружаем библиотеку…"));
   try {
    const entries=await libraryApi.list({type:type.value||null,search:search.value,includeArchived:showArchived.checked});
    if(sequence!==renderSequence)return;
    results.replaceChildren();
    if(!entries.length){results.append(el("p","campaign-status","Пока нет записей. Можно добавить собственный материал Homebrew."));return;}
    for(const entry of entries){
     const item=el("article","feature-card library-entry");
     item.append(el("h3","",entry.name));
     if(entry.archived_at)item.append(el("p","campaign-status","В архиве"));
     if(entry.name_original)item.append(el("p","campaign-status",entry.name_original));
     if(entry.summary)item.append(el("p","",entry.summary));
     const meta=[LABELS[entry.entry_type]||entry.entry_type,entry.cost_mode==="fixed"?`${entry.base_cost} CP`:entry.cost_mode==="per_level"?`${entry.base_cost} CP за уровень`:entry.entry_type==="perk"&&entry.rules_data?.cost?.type==="range"?`${entry.rules_data.cost.min}–${entry.rules_data.cost.max} CP`:"Стоимость по описанию",entry.source,entry.source_page].filter(Boolean).join(" · ");
     item.append(el("p","campaign-status",meta));
     const details=el("details","library-entry-details");
     details.append(el("summary","","Полное описание"));
     details.append(el("p","",entry.description||"Описание пока не добавлено."));
     item.append(details);
     appendRulesData(item,entry.rules_data);
     if(entry.tags?.length)item.append(el("p","campaign-status",entry.tags.join(" · ")));
     const currentUserId=session?.getUser?.()?.id;
     if(entry.is_homebrew&&entry.created_by&&entry.created_by===currentUserId){
      const actions=el("div","library-entry-actions");
      const edit=button("Редактировать","button button-secondary");edit.type="button";
      edit.addEventListener("click",()=>{
       editingEntryId=entry.id;editingEntryArchived=Boolean(entry.archived_at);name.value=entry.name||"";original.value=entry.name_original||"";
       category.value=entry.entry_type;summary.value=entry.summary||"";description.value=entry.description||"";
       costMode.value=entry.cost_mode||"none";cost.value=entry.base_cost??"";
       maxLevel.value=entry.max_level??"";rulesData.value=JSON.stringify(entry.rules_data||{},null,2);
       tags.value=(entry.tags||[]).join(", ");source.value=entry.source||"";sourcePage.value=entry.source_page||"";
       translation.value=entry.translation_credit||"";license.value=entry.license_note||"";
       save.textContent="Сохранить изменения";cancel.hidden=false;form.open=true;form.scrollIntoView({behavior:"smooth",block:"start"});
      });
      const archive=button(entry.archived_at?"Восстановить":"В архив","button button-secondary");archive.type="button";
      archive.addEventListener("click",async()=>{
       if(!entry.archived_at&&!globalThis.confirm("Переместить Homebrew-запись в архив? Она исчезнет из обычного списка, но останется в данных персонажей."))return;
       archive.disabled=true;
       try{
        await libraryApi.save({id:entry.id,name:entry.name,originalName:entry.name_original,type:entry.entry_type,
         summary:entry.summary,description:entry.description,costMode:entry.cost_mode,baseCost:entry.base_cost,
         maxLevel:entry.max_level,rulesData:entry.rules_data,tags:(entry.tags||[]).join(", "),
         source:entry.source,sourcePage:entry.source_page,translationCredit:entry.translation_credit,
         licenseNote:entry.license_note,archived:!entry.archived_at});
        await render();
       }catch(error){notice(status,error.message||"Не удалось архивировать запись.","error");}
       finally{archive.disabled=false;}
      });
      actions.append(edit,archive);item.append(actions);
     }
     results.append(item);
    }
   } catch(error){if(sequence!==renderSequence)return;results.replaceChildren();notice(results,error.message||"Не удалось загрузить библиотеку.","error");}
  };
  search.addEventListener("input",()=>{clearTimeout(searchTimer);searchTimer=setTimeout(render,250);});
  search.addEventListener("keydown",event=>{if(event.key==="Enter"){event.preventDefault();clearTimeout(searchTimer);render();}});
  type.addEventListener("change",render);
  showArchived.addEventListener("change",render);
  const form=el("details","feature-card library-homebrew-form");
  form.append(el("summary","","Добавить Homebrew материал"));
  const name=field(form,"homebrewName","Название",{maxLength:160});
  const original=field(form,"homebrewOriginal","Оригинальное название",{required:false,maxLength:160});
  const category=selectField(form,"homebrewType","Категория",TYPES.slice(1));
  const summary=field(form,"homebrewSummary","Краткое описание",{required:false,maxLength:2000});
  const description=field(form,"homebrewDescription","Полное описание",{required:false,maxLength:20000,rows:6});
  const costMode=selectField(form,"homebrewCostMode","Стоимость",[["none","Не задана"],["fixed","Фиксированная"],["per_level","За уровень"],["variable","Переменная"]]);
  const cost=field(form,"homebrewCost","Стоимость в CP",{type:"number",value:"0",required:false});
  const maxLevel=field(form,"homebrewMaxLevel","Максимальный уровень (оставьте пустым, если нет предела)",{type:"number",value:"1",required:false});
  const rulesData=field(form,"homebrewRulesData","Дополнительные параметры правил (JSON)",{required:false,maxLength:20000,rows:5});
  rulesData.placeholder='{"cp_value":-1}';
  const tags=field(form,"homebrewTags","Теги через запятую",{required:false});
  const source=field(form,"homebrewSource","Источник",{required:false,maxLength:300});
  const sourcePage=field(form,"homebrewPage","Страница",{required:false,maxLength:100});
  const translation=field(form,"homebrewTranslation","Перевод / автор",{required:false,maxLength:300});
  const license=field(form,"homebrewLicense","Лицензия / разрешение",{required:false,maxLength:1000});
  const save=button("Добавить в общую библиотеку","button button-primary"); save.type="button";
  const cancel=button("Отменить редактирование","button button-secondary");cancel.type="button";cancel.hidden=true;
  form.append(cancel);
  const resetForm=()=>{editingEntryId=null;editingEntryArchived=false;name.value="";original.value="";category.value="other";summary.value="";description.value="";
   costMode.value="none";cost.value="0";maxLevel.value="1";rulesData.value="";tags.value="";source.value="";
   sourcePage.value="";translation.value="";license.value="";save.textContent="Добавить в общую библиотеку";cancel.hidden=true;};
  cancel.addEventListener("click",resetForm);
  form.append(save);
  save.addEventListener("click",async()=>{
   save.disabled=true;
   try {
    await libraryApi.save({id:editingEntryId,name:name.value,originalName:original.value,type:category.value,summary:summary.value,description:description.value,
     costMode:costMode.value,baseCost:cost.value,maxLevel:maxLevel.value.trim()===""?null:Number(maxLevel.value),rulesData:rulesData.value.trim()===""?{}:JSON.parse(rulesData.value),tags:tags.value,source:source.value,sourcePage:sourcePage.value,
     translationCredit:translation.value,licenseNote:license.value,archived:editingEntryArchived});
    status.textContent=editingEntryId?"Изменения Homebrew сохранены.":"Материал добавлен в общую библиотеку.";
    form.open=false;resetForm();
    await render();
   } catch(error){notice(status,error.message||"Не удалось сохранить материал.","error");}
   finally{save.disabled=false;}
  });
  panel.append(form);
  await render();
 };
}
