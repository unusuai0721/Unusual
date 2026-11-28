const sentences=new Intl.Segmenter('zh',{granularity:'sentence'});

export function replyMessageLimit(group){
  return group.multiReply ? Math.min(10,group.maxReplyMessages??3) : group.sentenceSplit ? 10 : 1;
}

export function replyParts(text,group){
  if(!group.multiReply&&!group.sentenceSplit)return text?[text]:[];
  const lines=String(text||'').split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
  const parts=group.sentenceSplit?lines.flatMap(line=>Array.from(sentences.segment(line),part=>part.segment.trim()).filter(Boolean)):lines;
  return parts.slice(0,replyMessageLimit(group));
}

export function replyBatchPrompt(group){
  if(!group.multiReply&&!group.sentenceSplit)return '';
  return '\n每行是一条独立的 QQ 消息，整轮最多 '+replyMessageLimit(group)+' 条；一句能说清就用一条。'+(group.sentenceSplit?'每条仅写一句。':'需要分开发送时才换行。')+'不加序号或列表格式。';
}
