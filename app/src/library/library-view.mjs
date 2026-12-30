import { button, card, el, field, notice, selectField } from "../core/dom.mjs";

const TYPES=[["","Все категории"],["skill","Навыки"],["advantage","Преимущества"],["disadvantage","Недостатки"],["quirk","Причуды"],["technique","Техники"],["spell","Заклинания"],["equipment","Снаряжение"],["template","Шаблоны"],["other","Прочее"]];
const LABELS=Object.fromEntries(TYPES);
export function createLibraryRenderer({root,libraryApi}) {
 return async function renderLibrary() {
  const panel=card("Общая библиотека GURPS","Материалы доступны всем кампаниям. Homebrew-записи видны всем пользователям.");
  root.replaceChildren(panel);
  const controls=el("section","library-controls");
  const search=field(controls,"librarySearch","Поиск по названию и тегам",{required:false,maxLength:120});
  const type=selectField(controls,"libraryType","Категория",TYPES);
  const status=el("p","campaign-status","");
  const results=el("div","library-results");
  panel.append(controls,status,results);
  const render=async()=>{
   results.replaceChildren(el("p","campaign-status","Загружаем библиотеку…"));
   try {
    const entries=await libraryApi.list({type:type.value||null,search:search.value});
    results.replaceChildren();
    if(!entries.length){results.append(el("p","campaign-status","Пока нет записей. Можно добавить собственный материал Homebrew."));return;}
    for(const entry of entries){
     const item=el("article","feature-card library-entry");
     item.append(el("h3","",entry.name));
     if(entry.name_original)item.append(el("p","campaign-status",entry.name_original));
     if(entry.summary)item.append(el("p","",entry.summary));
     const meta=[LABELS[entry.entry_type]||entry.entry_type,entry.cost_mode==="fixed"?`${entry.base_cost} CP`:entry.cost_mode==="per_level"?`${entry.base_cost} CP за уровень`:"Стоимость по описанию",entry.source,entry.source_page].filter(Boolean).join(" · ");
     item.append(el("p","campaign-status",meta));
     const details=el("details","library-entry-details");
     details.append(el("summary","","Полное описание"));
     details.append(el("p","",entry.description||"Описание пока не добавлено."));
     item.append(details);
     if(entry.tags?.length)item.append(el("p","campaign-status",entry.tags.join(" · ")));
     results.append(item);
    }
   } catch(error){results.replaceChildren();notice(results,error.message||"Не удалось загрузить библиотеку.","error");}
  };
  search.addEventListener("change",render); type.addEventListener("change",render);
  const form=el("details","feature-card library-homebrew-form");
  form.append(el("summary","","Добавить Homebrew материал"));
  const name=field(form,"homebrewName","Название",{maxLength:160});
  const original=field(form,"homebrewOriginal","Оригинальное название",{required:false,maxLength:160});
  const category=selectField(form,"homebrewType","Категория",TYPES.slice(1));
  const summary=field(form,"homebrewSummary","Краткое описание",{required:false,maxLength:2000});
  const description=field(form,"homebrewDescription","Полное описание",{required:false,maxLength:20000,rows:6});
  const costMode=selectField(form,"homebrewCostMode","Стоимость",[["none","Не задана"],["fixed","Фиксированная"],["per_level","За уровень"],["variable","Переменная"]]);
  const cost=field(form,"homebrewCost","Стоимость в CP",{type:"number",value:"0",required:false});
  const maxLevel=field(form,"homebrewMaxLevel","Максимальный уровень",{type:"number",value:"1",required:false});
  const tags=field(form,"homebrewTags","Теги через запятую",{required:false});
  const source=field(form,"homebrewSource","Источник",{required:false,maxLength:300});
  const sourcePage=field(form,"homebrewPage","Страница",{required:false,maxLength:100});
  const translation=field(form,"homebrewTranslation","Перевод / автор",{required:false,maxLength:300});
  const license=field(form,"homebrewLicense","Лицензия / разрешение",{required:false,maxLength:1000});
  const save=button("Добавить в общую библиотеку","button button-primary"); save.type="button";
  form.append(save);
  save.addEventListener("click",async()=>{
   save.disabled=true;
   try {
    await libraryApi.save({name:name.value,originalName:original.value,type:category.value,summary:summary.value,description:description.value,
     costMode:costMode.value,baseCost:cost.value,maxLevel:maxLevel.value,tags:tags.value,source:source.value,sourcePage:sourcePage.value,
     translationCredit:translation.value,licenseNote:license.value});
    status.textContent="Материал добавлен в общую библиотеку.";
    form.open=false; name.value="";original.value="";summary.value="";description.value="";
    await render();
   } catch(error){notice(status,error.message||"Не удалось сохранить материал.","error");}
   finally{save.disabled=false;}
  });
  panel.append(form);
  await render();
 };
}
