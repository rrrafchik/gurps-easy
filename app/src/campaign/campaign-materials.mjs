import { button, card, el, errorText, field, notice, selectField } from "../core/dom.mjs";
import { createCampaignRoomNavigation } from "./campaign-room-nav.mjs";

const SCHEMAS = {
 npc: [["name","Имя"],["description","Описание"],["appearance","Внешность"],["role","Роль"],["faction","Фракция"],["location","Местоположение"],["gm_notes","Заметки GM"],["stats","Характеристики и статы"],["skills","Навыки"],["advantages","Преимущества"],["disadvantages","Недостатки"],["abilities","Способности"],["equipment","Экипировка"],["secrets","Секреты"]],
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
      for(const [key,label] of fields){
       const value=item.payload?.[key];
       if(value===undefined||value===null||value==="")continue;
       const block=el("div","material-field");
       block.append(el("strong","",label));
       block.append(el("p","",typeof value==="string"?value:JSON.stringify(value)));
       article.append(block);
      }
      if(canManage){
       const visibility=el("details","material-visibility");
       visibility.append(el("summary","","Видимость для игроков"));
       const publicToggle=el("label","material-toggle");
       const visible=el("input");visible.type="checkbox";visible.checked=item.visible_to_players;
       publicToggle.append(visible,el("span","","Материал доступен игрокам"));
       visibility.append(publicToggle);
       const selected=new Set(item.visible_fields||[]);
       for(const [key,label] of fields){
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
   let editor;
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
     for(const [key,label] of SCHEMAS[type.value]){
      const input=field(payloadFields,key,label,{required:false,value:typeof item?.payload?.[key]==="string"?item.payload[key]:item?.payload?.[key]?JSON.stringify(item.payload[key],null,2):"",rows:2,maxLength:12000});
      inputs.set(key,input);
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
       if(["stats","skills","abilities","equipment","secrets"].includes(key)){
        try{payload[key]=JSON.parse(value);}catch{throw new TypeError(`Поле «${key}» должно содержать корректный JSON.`);}
       }else payload[key]=value;
      }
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
