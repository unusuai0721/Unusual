import {createHash} from 'node:crypto';
import {loadQQImage, qqImageUrl} from './vision.mjs';

const qqId=value=>/^[1-9]\d{4,19}$/.test(String(value||''))?String(value):'';
const clean=value=>typeof value==='string'?value.replace(/[\r\n\[\]\u0000-\u001F]/g,' ').trim().slice(0,120):'';

export class QqFavorites {
  constructor(store,call,active){
    this.store=store;
    this.call=call;
    this.active=active;
    this.catalog=new Map();
  }
  current(){return qqId(this.active());}
  clear(){this.catalog=new Map();this.account='';}
  key(account){return 'qq:favorite-descriptions:'+account;}
  items(taggedOnly=false){
    const account=this.current();
    if(!account||this.account!==account)return [];
    const saved=this.store.getMeta(this.key(account),{});
    return [...this.catalog.values()].map(({id,description})=>{
      const note=saved[id]??description;
      return {name:id,tags:note?note.split(/[，、；;。！？!?,\s]+/).filter(Boolean).slice(0,8):[],description:note,originalDescription:description,
        url:'/api/emoji/favorites/image?id='+encodeURIComponent(id),favorite:true};
    }).filter(item=>!taggedOnly||item.tags.length);
  }
  async sync(){
    const account=this.current();
    if(!account)throw Error('先连接个人 QQ，再同步收藏。');
    const config=this.store.configView.onebot;
    const online=async()=>qqId((await this.call(config,'get_login_info',{}))?.user_id);
    if(await online()!==account)throw Error('QQ 正在切换，请稍后重试。');
    let rows;
    try{rows=await this.call(config,'fetch_custom_face_detail',{count:500});}
    catch{rows=await this.call(config,'fetch_custom_face',{count:500});}
    if(!Array.isArray(rows))throw Error('当前桥接没有返回收藏表情列表。');
    if(await online()!==account||this.current()!==account)throw Error('QQ 已切换，请刷新收藏。');
    let skipped=0;
    const next=new Map();
    for(const row of rows.slice(0,500)){
      const raw=typeof row==='string'?row:row?.url;
      const url=qqImageUrl(typeof raw==='string'?raw.replace(/^http:/,'https:'):raw);
      if(!url){skipped++;continue;}
      const key=clean(row?.md5)||clean(row?.resId)||clean(row?.emojiId)||new URL(url).pathname;
      const id='qqfav-'+createHash('sha256').update(key).digest('hex').slice(0,24);
      const description=clean(row?.description)||clean(row?.desc)||clean(row?.caption)||clean(row?.summary);
      next.set(id,{id,url,description});
    }
    this.account=account;this.catalog=next;
    return {items:this.items(),skipped};
  }
  set({name,description}){
    const account=this.current();
    if(!account||this.account!==account||!this.catalog.has(name))throw Error('先同步当前账号的收藏表情。');
    const saved=this.store.getMeta(this.key(account),{});
    if(clean(description))saved[name]=clean(description);
    else delete saved[name];
    this.store.setMeta(this.key(account),saved);
    return this.items().find(item=>item.name===name);
  }
  async image(name){
    const account=this.current(),item=this.catalog.get(name);
    if(!account||this.account!==account||!item)throw Error('当前账号的收藏表情不可用，请重新同步。');
    const data=await loadQQImage(item.url);
    if(this.current()!==account||this.catalog.get(name)!==item)throw Error('QQ 已切换，请重新同步收藏。');
    const [head,base64]=data.split(',');
    return {mime:head.slice(5,-7),base64};
  }
  async segment(name){
    const {base64}=await this.image(name);
    return {type:'image',data:{file:'base64://'+base64}};
  }
}
