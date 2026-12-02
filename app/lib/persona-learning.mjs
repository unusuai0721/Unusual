import {evidence} from './memory-evidence.mjs';
export function stripLearning(raw){
 const input=String(raw||'');const match=input.match(/<persona_update>([\s\S]*?)<\/persona_update>/);
 let patch=null;try{if(match&&match[1].length<=1600)patch=JSON.parse(match[1]);}catch{}
 return {text:input.replace(/<persona_update>[\s\S]*?(?:<\/persona_update>|$)/g,'').replace(/<\/?persona_update[^>]*>?/g,''),patch};
}
export class PersonaLearning{
 constructor(store,now=Date.now){this.store=store;this.now=now;}
 get(id){return this.store.getMeta('persona:learning:'+id,{text:'',enabled:true,revision:0,updates:0,count:0,lastAttempt:0,updatedAt:null,history:[]});}
 write(id,next,source){const old=this.get(id);const value={...next,revision:old.revision+1,updatedAt:new Date(this.now()).toISOString(),history:[...old.history,{text:old.text,enabled:old.enabled,at:old.updatedAt,source}].slice(-20)};this.store.setMeta('persona:learning:'+id,value);this.store.log('info','persona.learning.updated',JSON.stringify({personaId:id,source,revision:value.revision}));return value;}
 edit(id,{text,enabled,revision}){
  if(!this.store.config.personas.some(p=>p.id===id))throw Error('请先保存这个人设');
  const old=this.get(id);if(revision!==old.revision)throw Object.assign(Error('可变人设刚被更新，请刷新后再编辑；你的输入尚未保存'),{status:409});
  if(typeof text!=='string'||text.length>2000||typeof enabled!=='boolean')throw Error('可变人设最多 2000 字，学习开关必须为布尔值');
  const sources={};for(const line of text.trim().split('\n').filter(Boolean))sources[line]=old.sources?.[line]||evidence({at:new Date(this.now()).toISOString(),senderName:'本机用户'},line,'manual');return this.write(id,{...old,text:text.trim(),sources,enabled},'manual');
 }
 applyReview(id,revision,items,source){
  const current=this.get(id);
  if(!current.enabled||current.revision!==revision||!items.length)return false;
  const sources={...current.sources};
  let lines=current.text.split('\n').filter(Boolean);
  for(const item of items){
   if(lines.includes(item.text))continue;
   const next=lines.filter(line=>line!==item.replace);
   if([...next,item.text].join('\n').length>2000)continue;
   if(item.replace)delete sources[item.replace];
   sources[item.text]=evidence(source,item.evidence,'model');
   lines=[...next,item.text];
  }
  const text=lines.join('\n');
  if(text===current.text)return false;
  this.write(id,{...current,text,sources,updates:(current.updates||0)+1},'model-review');
  return true;
 }
}
