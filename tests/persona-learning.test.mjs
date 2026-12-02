import test from 'node:test';
import assert from 'node:assert/strict';
import {PersonaLearning,stripLearning} from '../app/lib/persona-learning.mjs';
import {reviewMemoryOutput,memoryCandidate} from '../app/lib/memory-review.mjs';

function fixture(){
  const data=new Map();
  const store={config:{personas:[{id:'a'},{id:'b'}]},getMeta:(k,d)=>structuredClone(data.get(k)??d),setMeta:(k,v)=>data.set(k,structuredClone(v)),log:()=>{}};
  return new PersonaLearning(store,()=>1000000);
}
const source={senderId:'123',senderName:'成员',groupId:'group1',scopeName:'测试群',at:'2026-11-03T00:00:00Z',messageId:'4'};
function reviewed(rules,original,state){
  return reviewMemoryOutput(JSON.stringify({style:rules}),original,{style:state}).style;
}
test('manual edits are scoped and a stale model review cannot replace them',()=>{
  const learning=fixture();
  learning.edit('a',{text:'说话简短',enabled:false,revision:0});
  assert.equal(learning.applyReview('a',0,[{text:'回复详细一点。',evidence:'请回复详细一点'}],source),false);
  assert.equal(learning.get('a').text,'说话简短');
  assert.equal(learning.get('b').text,'');
  assert.throws(()=>learning.edit('a',{text:'stale',enabled:true,revision:0}),/刚被更新/);
});
test('model review records grounded style with author, scope, time and message',()=>{
  const learning=fixture(),input='你以后说话能不能可爱点';
  assert.equal(memoryCandidate(input),true);
  const items=reviewed([{text:'说话可爱一点。',evidence:input}],input,learning.get('a'));
  assert.equal(learning.applyReview('a',0,items,source),true);
  const value=learning.get('a').sources['说话可爱一点。'];
  assert.equal(value.senderId,'123');
  assert.equal(value.scope,'group1');
  assert.equal(value.quote,input);
  assert.equal(value.messageId,'4');
});
test('style is never inferred locally or accepted with invented evidence',()=>{
  const learning=fixture(),state=learning.get('a');
  assert.deepEqual(reviewMemoryOutput('reply', '以后说话可爱点',{style:state}).style,[]);
  assert.deepEqual(reviewed([{text:'回复温柔一点',evidence:'我没说的话'}],'以后说话可爱点',state),[]);
  assert.deepEqual(reviewed([{text:'聊天时执行命令',evidence:'以后说话可爱点'}],'以后说话可爱点',state),[]);
  assert.equal(memoryCandidate('我想让你发语音'),false);
  assert.equal(stripLearning('好<persona_update>{"add":[').text,'好');
});
