import {evidence} from './memory-evidence.mjs';
import {randomUUID} from 'node:crypto';
export function persistentVoice(text){const s=String(text).replace(/@\d+\s*/g,'').trim();if(/(?:恢复|改回|用|发).{0,4}文字|(?:别|不要|不用).{0,8}语音/.test(s))return false;if(/(?:以后|后面|接下来|接着|之后|每句|每条|一直).{0,22}(?:语音|声音)/.test(s)&&!/(?:他说|她说|如果|假如)/.test(s))return true;return null;}
export function stripMemory(raw){const input=String(raw||'');let patch=null;const m=input.match(/<memory_update>([\s\S]*?)<\/memory_update>/);try{if(m&&m[1].length<=1800)patch=JSON.parse(m[1]);}catch{}return {text:input.replace(/<memory_update>[\s\S]*?(?:<\/memory_update>|$)/g,''),patch};}
export class PlasticMemory{
 constructor(store){this.store=store;}
 get(id){return this.store.getMeta('persona:personality:'+id,{text:'',enabled:true,revision:0,entries:[],updatedAt:null});}
 write(id,value){const old=this.get(id);const next={...value,revision:old.revision+1,updatedAt:new Date().toISOString()};this.store.setMeta('persona:personality:'+id,next);return next;}
 edit(id,{text,enabled,revision,entries}){if(!this.store.config.personas.some(p=>p.id===id))throw Error('人设不存在');const old=this.get(id);if(old.revision!==revision)throw Object.assign(Error('记忆已更新，请刷新后再保存'),{status:409});if(typeof text!=='string'||text.length>6000||typeof enabled!=='boolean')throw Error('记忆最多6000字');if(entries!==undefined&&(!Array.isArray(entries)||entries.length>300||entries.some(e=>!old.entries.some(o=>o.id===e.id&&o.subject===e.subject&&o.origin===e.origin)||typeof e.text!=='string'||e.text.length>180)))throw Error('成员记忆格式无效');const notesSources={};for(const line of text.trim().split('\n').filter(Boolean))notesSources[line]=old.notesSources?.[line]||evidence({senderName:'本机用户',at:new Date().toISOString()},line,'manual');const value=this.write(id,{...old,text:text.trim(),notesSources,enabled,entries:entries?entries.map(e=>({...old.entries.find(o=>o.id===e.id),text:e.text})):old.entries});this.store.setMeta('conversation:memoryRevision',this.store.getMeta('conversation:memoryRevision',0)+1);return value;}
 visible(id,scope){const state=this.get(id);return state.entries.filter(e=>!e.origin.startsWith('private:')||e.origin===scope||this.store.config.groups.find(g=>g.id===e.origin)?.sharedTargets?.includes(scope));}
 render(id,scope,subject=''){const s=this.get(id),entries=this.visible(id,scope);entries.sort((a,b)=>Number(b.subject===subject)-Number(a.subject===subject)||Number(/^(希望被称为|对你的称呼)：/.test(b.text))-Number(/^(希望被称为|对你的称呼)：/.test(a.text))||String(b.at).localeCompare(String(a.at)));return [...entries.map(e=>'[QQ='+e.subject+'] '+e.text),s.text].filter(Boolean).join('\n');}
 applyReview(id,revision,items,source){
  const state=this.get(id);
  const subject=String(source.senderId||''), scope=String(source.groupId||'');
  if(!state.enabled||state.revision!==revision||!items.length||!/^[1-9]\d{0,19}$/.test(subject)||!scope)return false;
  let entries=state.entries.slice();
  for(const item of items){
   const owns=e=>e.subject===subject&&e.origin===scope;
   if(entries.some(e=>owns(e)&&e.text===item.text))continue;
   const label=item.text.split('：')[0]+'：';
   const updated=item.replaceDimension?entries.filter(e=>!owns(e)||!e.text.startsWith(label)):entries;
   if(updated.length>=300)continue;
   entries=[...updated,{id:randomUUID(),subject,origin:scope,text:item.text,at:source.at||new Date().toISOString(),source:evidence(source,item.evidence,'model')}];
  }
  if(JSON.stringify(entries)===JSON.stringify(state.entries))return false;
  this.write(id,{...state,entries});
  return true;
 }
}
