import test from 'node:test';
import assert from 'node:assert/strict';
import {PlasticMemory,persistentVoice,stripMemory} from '../app/lib/plastic-memory.mjs';
import {reviewMemoryOutput} from '../app/lib/memory-review.mjs';
import {privateCommand,resolveTarget} from '../app/lib/conversations.mjs';

function fixture(){
  const meta=new Map();
  const store={config:{personas:[{id:'p'}],groups:[{id:'private:1',sharedTargets:['a']},{id:'a'},{id:'b'}]},getMeta:(k,d)=>structuredClone(meta.get(k)??d),setMeta:(k,v)=>meta.set(k,structuredClone(v))};
  return {store,m:new PlasticMemory(store)};
}
function review(m,input,facts,scope='a',sender='1'){
  const state=m.get('p');
  const items=reviewMemoryOutput(JSON.stringify({facts}),input,{personality:state}).facts;
  return m.applyReview('p',state.revision,items,{groupId:scope,senderId:sender,senderName:'测试成员',messageId:'99'});
}

test('reviewed addresses preserve source, replace within scope and respect private sharing',()=>{
  const {store,m}=fixture();
  review(m,'以后叫我小主人',[{kind:'address',value:'小主人',evidence:'以后叫我小主人'}],'private:1');
  assert.match(new PlasticMemory(store).render('p','a'),/小主人/);
  assert.equal(m.render('p','b'),'');
  review(m,'以后改叫我小桃',[{kind:'address',value:'小桃',evidence:'以后改叫我小桃'}],'private:1');
  assert.doesNotMatch(m.render('p','a'),/小主人/);
  assert.equal(m.get('p').entries[0].source.quote,'以后改叫我小桃');
  assert.equal(m.get('p').entries[0].source.senderName,'测试成员');
  assert.throws(()=>m.edit('p',{text:'old',enabled:true,revision:0}),/更新/);
});
test('confirmation, invented evidence and remembered banter are rejected',()=>{
  const {m}=fixture();
  assert.equal(review(m,'记住了吗？',[{kind:'event',value:'你很喜欢游泳',evidence:'记住了吗？'}]),false);
  assert.equal(review(m,'那我记住你得意的样子啦',[{kind:'event',value:'得意的样子',evidence:'那我记住你得意的样子啦'}]),false);
  assert.equal(review(m,'小星你好呀',[{kind:'address',value:'小桃',evidence:'叫我小桃吧'}]),false);
  assert.equal(review(m,'他说以后叫我小桃',[{kind:'address',value:'小桃',evidence:'以后叫我小桃'}]),false);
  assert.equal(review(m,'我喜欢游泳',[{kind:'interest',value:'游泳',evidence:'我喜欢游泳'}]),true);
});
test('current user memory comes before long general notes',()=>{
  const {m}=fixture();
  review(m,'以后叫我鲸鱼',[{kind:'address',value:'鲸鱼',evidence:'以后叫我鲸鱼'}]);
  const state=m.get('p');
  m.edit('p',{text:'通用说明'.repeat(100),enabled:true,revision:state.revision});
  assert.ok(m.render('p','a','1').indexOf('鲸鱼')<m.render('p','a','1').indexOf('通用说明'));
});
test('legacy memory output and private relay boundaries are still supported',()=>{
  assert.equal(stripMemory('好<memory_update>{"add":[').text,'好');
  assert.equal(persistentVoice('之后每句都发语音'),true);
  assert.equal(persistentVoice('别发语音了'),false);
  const result=privateCommand('你去un、测试成员7那个群@测试成员7，说:你好');
  assert.equal(result.kind,'relay');
  assert.equal(result.member,'测试成员7');
  assert.equal(result.text,'你好');
  assert.equal(resolveTarget('123这个群',[{id:'123',enabled:true}],['123']).id,'123');
  assert.throws(()=>resolveTarget('123这个群',[{id:'123',enabled:true}],[]));
});
