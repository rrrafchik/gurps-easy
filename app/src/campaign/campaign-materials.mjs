import { button, card, el, errorText, field, notice, selectField } from "../core/dom.mjs";
import { createCampaignRoomNavigation } from "./campaign-room-nav.mjs";
import { parseNpcJson } from "./npc-json.mjs";
import { createNpcSheet } from "./npc-sheet.mjs";

const SCHEMAS = {
 npc: [["name","Имя"],["description","Краткое описание"],["appearance","Внешность"],["role","Роль"],["faction","Фракция"],["location","Местоположение"],["gm_notes","Заметки GM"],["secrets","Секреты"]],
 location: [["name","Название"],["description","Описание"],["region","Регион"],["gm_notes","Заметки GM"],["secrets","Секреты"]],
 note: [["category","Категория"],["body","Текст заметки"],["gm_notes","Заметки GM"]],
 map: [["description","Описание карты"],["region","Регион"],["gm_notes","Заметки GM"],["storage_path","Путь к файлу (резерв для Storage)"]]
};
const LABELS = { npc:"NPC", location:"Локация", note:"Заметка", map:"Карта" };

export function createCampaignMaterialsRenderer({ root, campaignApi }) {
 return async function renderCampaignMaterials(campaignId) {
  const panel=card("Материалы кампании","Общая библиотека NPC, локаций, заметок и карт.");
  root.replaceChildren(panel);
  panel.append(createCampaignRoomNavigation(campaignId,"materials"));
  try {
   const [campaign,canManage]=await Promise.all([campaignApi.get(campaignId),campaignApi.hasPermission(campaignId,"character.manage")]);
   if(!campaign){panel.append(el("p","notice-error","Кампания не найдена или доступ закрыт."));return;}
   const list=el("section","feature-card campaign-material-list");
   list.append(el("h2","","Библиотека материалов"));
   panel.append(list);
   let editor;
   let activeSheet;
   const openNpcSheet=(item)=>{
    activeSheet?.remove();
    list.hidden=true;
    activeSheet=createNpcSheet({
     item,canManage,
     onClose:()=>{activeSheet?.remove();activeSheet=null;list.hidden=false;},
     onSave:async payload=>{
      await campaignApi.saveMaterial(campaignId,{id:item.id,type:"npc",title:item.title,payload});
      item.payload=payload;
      await refresh();
     }
    });
    list.after(activeSheet);
   };
   const refresh=async()=>{
    list.replaceChildren(el("h2","","Библиотека материалов"),el("p","loading-state","Загружаем материалы…"));
    try{
     const rows=await campaignApi.listMaterials(campaignId);
     list.replaceChildren(el("h2","","Библиотека материалов"));
     if(!rows.length)list.append(el("p","lead","Материалов пока нет."));
     for(const item of rows){
      const article=el("article","campaign-card material-card");
      article.append(el("h3","",item.title),el("span","campaign-status",LABELS[item.type]||item.type));
      const fields=SCHEMAS[item.type]||[];
      if(item.type==="npc"){
       const open=button("", "npc-material-file");
       open.type="button";
       open.setAttribute("aria-label", "Открыть лист NPC: "+item.title);
       const fileIcon=el("span","npc-material-file-icon","📄");
       const fileTitle=el("strong","",""+item.title);
       const fileHint=el("span","campaign-status",item.payload?.description||"Открыть лист NPC");
       open.append(fileIcon,fileTitle,fileHint);
       open.addEventListener("click",()=>openNpcSheet(item));
       article.append(open);
       if(canManage && item.payload?.gm_notes) article.append(el("p","material-field","Заметки GM: "+item.payload.gm_notes));
      }else{
       for(const [key,label] of fields){
        const value=item.payload?.[key];if(value===undefined||value===null||value==="")continue;
        const block=el("div","material-field");block.append(el("strong","",label));
        block.append(el("p","",typeof value==="string"?value:JSON.stringify(value)));article.append(block);
       }
      }
      if(canManage){
       const visibility=el("details","material-visibility");
       visibility.append(el("summary","","Видимость для игроков"));
       const publicToggle=el("label","material-toggle");
       const visible=el("input");visible.type="checkbox";visible.checked=item.visible_to_players;
       publicToggle.append(visible,el("span","","Материал доступен игрокам"));
       visibility.append(publicToggle);
       const selected=new Set(item.visible_fields||[]);
       const visibilityFields=item.type==="npc"?fields.filter(([key])=>key!=="gm_notes"&&key!=="secrets"):fields;
       for(const [key,label] of visibilityFields){
        if(!(key in (item.payload||{})))continue;
        const wrap=el("label","material-toggle");
        const check=el("input");check.type="checkbox";check.checked=selected.has(key);check.disabled=!visible.checked;
        check.addEventListener("change",()=>check.checked?selected.add(key):selected.delete(key));
        visible.addEventListener("change",()=>{check.disabled=!visible.checked;});
        wrap.append(check,el("span","",label));visibility.append(wrap);
       }
       const saveVisibility=button("Сохранить видимость","button button-secondary");
       saveVisibility.addEventListener("click",async()=>{
        saveVisibility.disabled=true;
        try{await campaignApi.setMaterialVisibility(campaignId,item.id,visible.checked,[...selected]);notice(article,"Видимость обновлена.","success");await refresh();}
        catch(error){notice(article,errorText(error),"error");saveVisibility.disabled=false;}
       });
       visibility.append(saveVisibility);article.append(visibility);
       const edit=el("button","button button-secondary","Изменить");
       edit.type="button";edit.addEventListener("click",()=>showEditor(item));
       const archive=el("button","button button-secondary","Архивировать");
       archive.type="button";archive.addEventListener("click",async()=>{
        if(!globalThis.confirm("Архивировать материал?"))return;
        archive.disabled=true;try{await campaignApi.archiveMaterial(campaignId,item.id);await refresh();}
        catch(error){notice(article,errorText(error),"error");archive.disabled=false;}
       });
       article.append(edit,archive);
      }
      list.append(article);
     }
    }catch(error){list.replaceChildren(el("h2","","Библиотека материалов"),el("p","notice-error",errorText(error)));}
   };
   const showEditor=(item=null)=>{
    editor?.remove();
    editor=el("section","feature-card material-editor");
    editor.append(el("h2","",item?"Изменить материал":"Новый материал"));
    const form=el("form","auth-form");
    const type=selectField(form,"type","Тип материала",Object.entries(LABELS).map(([v,l])=>[v,l]));
    const title=field(form,"title","Заголовок",{value:item?.title||"",maxLength:160});
    const payloadFields=el("div","material-payload-fields");
    const inputs=new Map();
    const renderFields=()=>{
     payloadFields.replaceChildren();inputs.clear();
     if(type.value==="npc"){
      for(const [key,label] of SCHEMAS.npc.filter(([key])=>key!=="secrets")){
       const input=field(payloadFields,key,label,{required:false,value:typeof item?.payload?.[key]==="string"?item.payload[key]:"",rows:key==="description"||key==="gm_notes"?3:1,maxLength:12000});
       inputs.set(key,input);
      }
      const secrets=field(payloadFields,"secrets","Секреты (только для мастера)",{required:false,value:typeof item?.payload?.secrets==="string"?item.payload.secrets:item?.payload?.secrets?JSON.stringify(item.payload.secrets,null,2):"",rows:3,maxLength:12000});
      inputs.set("secrets",secrets);
      const importHeading=el("h3","","Файл статов NPC");
      payloadFields.append(importHeading);
      const fileWrap=el("label","form-field");fileWrap.append(el("span","","Загрузить JSON-файл"));
      const fileInput=el("input","form-input");fileInput.type="file";fileInput.accept=".json,application/json";fileWrap.append(fileInput);payloadFields.append(fileWrap);
      const jsonInput=field(payloadFields,"stat_block_json","Или вставить JSON целиком",{required:false,value:item?.payload?.stat_block?JSON.stringify(item.payload.stat_block,null,2):"",rows:8,maxLength:32768});
      inputs.set("stat_block_json",jsonInput);
      fileInput.addEventListener("change",async()=>{
       const file=fileInput.files?.[0];if(!file)return;
       if(file.size>32768){notice(editor,"Файл NPC превышает 32 КБ.","error");fileInput.value="";return;}
       jsonInput.value=await file.text();
      });
      const hint=el("p","form-hint","Поддерживаются экспорт GURPS Easy и внешние JSON-структуры. Неизвестные поля сохраняются в блоке мастера.");
      payloadFields.append(hint);
     }else{
      for(const [key,label] of SCHEMAS[type.value]){
       const input=field(payloadFields,key,label,{required:false,value:typeof item?.payload?.[key]==="string"?item.payload[key]:item?.payload?.[key]?JSON.stringify(item.payload[key],null,2):"",rows:2,maxLength:12000});
       inputs.set(key,input);
      }
     }
    };
    type.value=item?.type||"npc";type.disabled=Boolean(item);renderFields();
    type.addEventListener("change",renderFields);
    const save=button(item?"Сохранить изменения":"Создать материал");
    const cancel=el("button","button button-secondary","Отмена");cancel.type="button";cancel.addEventListener("click",()=>editor.remove());
    form.append(payloadFields,save,cancel);editor.append(form);list.before(editor);
    form.addEventListener("submit",async event=>{
     event.preventDefault();save.disabled=true;
     try{
      const payload={};
      for(const [key,input] of inputs){
       const value=input.value.trim();if(!value)continue;
       if(key==="stat_block_json"){
        const imported=parseNpcJson(value);
        payload.stat_block={...imported.stat_block};
        if(Object.hasOwn(payload.stat_block,"secrets")){
         if(!payload.secrets) payload.secrets=typeof payload.stat_block.secrets==="string"?payload.stat_block.secrets:JSON.stringify(payload.stat_block.secrets,null,2);
         delete payload.stat_block.secrets;
        }
       }else payload[key]=value;
      }
      if(type.value==="npc" && !payload.stat_block && item?.payload?.stat_block) payload.stat_block=item.payload.stat_block;
      await campaignApi.saveMaterial(campaignId,{id:item?.id||null,type:type.value,title:title.value,payload});
      editor.remove();await refresh();
     }catch(error){notice(editor,errorText(error),"error");save.disabled=false;}
    });
   };
   if(canManage){
    const create=el("button","button button-primary","Добавить материал");create.type="button";
    create.addEventListener("click",()=>showEditor());panel.insertBefore(create,list);
   }
   await refresh();
  }catch(error){panel.append(el("p","notice-error",errorText(error)));}
 };
}
