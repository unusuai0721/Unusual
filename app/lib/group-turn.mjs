
export function usesLightReactions(group) {
  return !!group && !String(group.id).startsWith('private:') &&
    (group.turnCheckEnabled ?? false);
}

const addressText=value=>String(value||'').normalize('NFKC').replace(/\s/g,'').toLowerCase();
function startsWithName(text,name) {
  const alias=addressText(name);
  if(alias.length<2||!text.startsWith(alias))return false;
  const rest=text.slice(alias.length);
  return !rest || /^[,，:：。!！?？、]|^(?:你|出来|在吗|在么|帮我|说句|来一下|来个|回答)/.test(rest);
}

export function groupTurnTarget({text,targets,selfIds,mentioned,quoted,quotedId,aliases,history,senderId,lastTurn,now}) {
  if(mentioned || targets.some(id=>selfIds.includes(id)))return 'mention';
  if(targets.some(id=>id!=='all'))return 'other';
  if(quoted)return quoted.role==='assistant'?'quote':'other';
  if(quotedId||targets.length)return 'ambient';

  const body=addressText(text).replace(/^@/,'');
  const namesSelf=aliases.some(name=>startsWithName(body,name));
  const namesOther=history.some(row=>row.role==='user'&&row.senderId!==senderId&&
    !selfIds.includes(row.senderId)&&startsWithName(body,row.senderName));
  if(namesSelf&&namesOther)return 'ambient';
  if(namesOther)return 'other';
  const asksAboutSelf=aliases.some(name=>{
    const alias=addressText(name);
    return alias.length>=2&&body.startsWith(alias)&&/^(?:怎么|咋|会不会|能不能|是不是|在不在|还在吗|会玩|睡了没)/.test(body.slice(alias.length));
  });
  if(namesSelf||asksAboutSelf)return 'name';
  if (isFollowUp({body,history,senderId,lastTurn,now}))return 'continuation';
  return 'ambient';
}

function isFollowUp({body,history,senderId,lastTurn,now}) {
  if (lastTurn?.recipient!==senderId || now-lastTurn.at<0 || now-lastTurn.at>90_000) return false;
  const anchor=history.findLastIndex(row=>row.id===lastTurn.rowId&&row.role==='assistant');
  if(anchor<0)return false;
  const interrupted=history.slice(anchor+1).some(row=>
    (row.role==='assistant'&&!isLightText(row.content)) ||
    (row.role==='user'&&(row.senderId!==senderId||looksDirectedElsewhere(row.content))));
  return !interrupted&&!looksDirectedElsewhere(body);
}

function looksDirectedElsewhere(value) {
  const body=String(value||'');
  return /^\[引用|(?:^|\s)@(?:全体成员|\d+)|没(?:有)?(?:在)?(?:和|跟)你说|不是(?:在)?(?:问|叫|跟你说|和你说)你?|别(?:再)?(?:回|接)我/.test(body);
}

function isLightText(text) {
  return KAOMOJI.includes(text)||NEUTRAL_SIGNS.includes(text)||['…','。','·','⋯','？!'].includes(text)||/^\[表情:[^\]\n]+\]$/.test(text);
}

export const OBSERVER_PROMPT = '\n这是两位群友之间的对话，你以第三者身份正常接一句。用名字或“他/她/你们”指明对象；不要把对方的“你”当成自己，也不要替群友回答。没有可靠姓名就用“刚才被问的那位”等称呼。';
export const CONTEXTUAL_TURN_PROMPT = '\n先判断这条群消息是否真的在对你说。结合发言者、引用、最近一问一答和话题。若明确是群友彼此说话，以[旁观]开头，再写一条第三者立场的正常回复；不要替成员作答，也不能只输出标记。若是对你说，直接回答。对象不明时自然接话，别擅自认领对话。';

export function parseContextualTurn(output) {
  const text=String(output||'').trim();
  const observer=text.match(/^\[旁观\][\s。.!！]*/);
  if(observer)return {target:'他人',reply:true,text:text.slice(observer[0].length).trim()};
  const marker=text.match(/^\s*[\[【]对象\s*[:：]\s*(自己|他人|不明)\s*[\]】]\s*[\[【]回应\s*[:：]\s*(正文|轻)\s*[\]】]/);
  if(!marker)return {target:'未标注',reply:true,text};
  return {target:marker[1],reply:true,text:text.slice(marker[0].length).trim()};
}

export function isReactionOnly(value) {
  const text=String(value||'').replace(/@\d+/g,'').trim();
  if(!text)return false;
  if(isLightText(text))return true;
  const rest=text.replace(/\[(?:QQ表情:[^\]]+|表情)\]/g,'').trim();
  return /^[\p{P}\p{S}\s]*$/u.test(rest);
}

export const GROUP_REPLY_PROMPT = '\n本条已确认可由你回应，请直接回答标出的当前发言。追问结合你刚才对该成员说的话。遇到简短问候或确认也正常回应，不输出群聊路由标签。历史中单独的颜文字、符号或表情只表示旁观。';

export const KAOMOJI = ['(・ω・)', '( ˙꒳˙ )', '(｡･ω･｡)', '(・_・)', '( ´ ▽ \x60 )'];
export const NEUTRAL_SIGNS = ['？', '……', '！', '？！'];
