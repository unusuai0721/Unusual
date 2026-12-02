import test from 'node:test';
import assert from 'node:assert/strict';
import { Moments } from '../app/lib/moments.mjs';
function fixture(){
  let value;
  const calls=[];
  const store={getMeta:(_,d)=>structuredClone(value??d),setMeta:(_,v)=>{value=structuredClone(v)},paths:{mediaPath:()=> 'D:/Unusual/data/emoji/demo.png'},config:{defaultProviderId:'a',providers:[{id:'a',enabled:true}],onebot:{},budget:{dailyTokenLimit:50000,maxInputTokens:9000,maxOutputTokens:300}},todayUsage:()=>({totalTokens:0}),recordUsage(){}};
  const api={generate:async()=>({text:'我今天给窗台上的豆苗量了身高。'}),onebotCall:async(_,action,params)=>{calls.push({action,params});return action==='get_friend_list'?[{user_id:123456,nickname:'朋友'}]:{tid:'test-id'};}};
  const media={listEmoji:()=>[{name:'demo.png'}]};
  const moments=new Moments(store,api,media,()=>true);
  return {moments,api,calls,store,due:()=>store.setMeta('',{...moments.state(),next:1})};
}
for (const mention of ['none','manual','auto'])test('scheduled moment '+mention,async()=>{
 const f=fixture(),initial=f.moments.state();assert.equal(initial.enabled,false);assert.equal(initial.chance,50);assert.equal(initial.hours,24);assert.equal(initial.mention,'none');
 f.moments.save({...initial,active:"测试",topic:"测试主题",enabled:true,prompt:'一个独立人设',mention,friend:'123456',chance:mention==='none'?0:100});
 await f.moments.tick();assert.equal(f.calls.length,0);f.due();await Promise.all([f.moments.tick(),f.moments.tick()]);
 const posts=f.calls.filter(x=>x.action==='send_qzone_msg');assert.equal(posts.length,1);assert.equal(posts[0].params.ugc_right,4);assert.equal(!!posts[0].params.images,mention!=='none');assert.equal(posts[0].params.content.includes('@{uin:123456,nick:朋友}'),mention!=='none');
 assert.equal(f.moments.state().history[0].tid,'test-id');await new Moments(f.store,f.api,{},()=>true).tick();assert.equal(f.calls.filter(x=>x.action==='send_qzone_msg').length,1);
});
test('unknown publish outcome does not retry the same time slot',async()=>{const f=fixture();f.moments.save({...f.moments.state(),active:"测试",topic:"测试主题",enabled:true,prompt:'test',chance:0});f.due();let count=0;f.api.onebotCall=async()=>{count++;throw Error('timeout')};await f.moments.tick();await f.moments.tick();assert.equal(count,1);assert.equal(f.moments.state().history[0].status,'未确认发布');});
test('web moments use retrieved sources and store references with the post',async()=>{
 const f=fixture(); f.moments.save({...f.moments.state(),active:"测试",topic:"测试主题",prompt:'日常',web:true,chance:0});
 f.api.momentSources=async()=>[{title:'测试新闻',url:'https://example.org/story',content:'测试内容'}];
 let prompt='';f.api.generate=async(_p,args)=>{prompt=args.messages[0].content;return {text:'我看到这个实验啦。'}};
 const result=await f.moments.tick(true);assert.match(prompt,/测试内容/);assert.equal(result.sources[0].title,'测试新闻');assert.equal(f.moments.state().enabled,false);assert.equal(f.calls.length,1);
});
test('empty web results stop before generating or publishing',async()=>{const f=fixture();f.moments.save({...f.moments.state(),active:"测试",topic:"测试主题",prompt:'测试',web:true});f.api.momentSources=async()=>[];await assert.rejects(f.moments.tick(true),/没有返回/);assert.equal(f.calls.length,0);});

test('legacy dynamic friend migrates and all selected friends are included once',async()=>{
  const f=fixture();
  const {friends:unused,...legacy}=f.moments.state();
  f.store.setMeta('',{...legacy,mention:'manual',friend:'123456'});
  assert.deepEqual(f.moments.state().friends,['123456']);
  const base=f.api.onebotCall;
  f.api.onebotCall=async(c,a,p)=>a==='get_friend_list'
    ?[{user_id:123456,nickname:'甲'},{user_id:234567,nickname:'乙'}]
    :base(c,a,p);
  f.moments.save({...f.moments.state(),active:"测试",topic:"测试主题",prompt:'日常',friends:['123456','234567','123456'],chance:0});
  assert.deepEqual(f.moments.state().friends,['123456','234567']);
  await f.moments.tick(true);
  assert.equal(f.calls.length,1);
  assert.match(f.calls[0].params.content,/@\{uin:123456,nick:甲\} @\{uin:234567,nick:乙\}$/);
  assert.deepEqual(f.moments.state().history[0].friends,['123456','234567']);
  f.moments.save({...f.moments.state(),active:"测试",topic:"测试主题",prompt:'日常',friends:['999999']});
  f.api.generate=()=>assert.fail('已失效的名单不应消耗模型调用');
  await assert.rejects(f.moments.tick(true),/找不到指定好友/);
  assert.equal(f.calls.length,1);
});

test('web off preserves the saved persona and topic and excludes old news and stock endings',async()=>{
 const f=fixture();
 f.store.config.search={enabled:true};
 f.moments.save({...f.moments.state(),active:'小日常',prompt:'用我的口吻，简短分享生活',topic:'具体的小发现',web:true,chance:0});
 f.store.setMeta('',{...f.moments.state(),history:[
  {at:100,status:'已发布',text:'旧科技头条，知道以后再看那些广告都有点不一样了。',sources:[{title:'旧科技头条',url:'https://example.org/old'}]},
 ]});
 const prior=f.moments.state();
 assert.equal(f.moments.save({...prior,prompt:prior.profiles[prior.active]}).revision,prior.revision);
 const changed=f.moments.setWeb(false);
 assert.equal(changed.web,false);
 assert.equal(changed.revision,prior.revision+1);
 assert.equal(changed.topic,prior.topic);
 assert.deepEqual(changed.profiles,prior.profiles);
 assert.equal(changed.next,prior.next);
 assert.throws(()=>f.moments.setWeb('false'),/布尔值/);
 f.api.momentSources=async()=>assert.fail('local topic must not search');
 f.api.generate=async(_,args)=>{
  assert.match(args.system,/用我的口吻，简短分享生活/);
  assert.match(args.system,/联网找话题已关闭/);
  assert.match(args.messages[0].content,/具体的小发现/);
  assert.doesNotMatch(args.messages[0].content,/旧科技头条|那些广告/);
  return {text:'我发现橘子皮晒干以后闻起来像糖，知道以后再看那袋干果都有点不一样了。'};
 };
 const posted=await f.moments.tick(true);
 assert.equal(posted.text,'我发现橘子皮晒干以后闻起来像糖。');
 assert.equal(f.moments.state().history[0].sourceMode,'topic');
 assert.equal(f.moments.state().history[0].profile,'小日常');
 assert.deepEqual(posted.sources,[]);
});
test('a web source collected before disabling the switch never reaches the model',async()=>{
 const f=fixture();
 f.moments.save({...f.moments.state(),active:'测试',prompt:'日常',topic:'今天的话题',web:true,chance:0});
 let finish;
 let started;
 const began=new Promise(resolve=>{started=resolve;});
 f.api.momentSources=()=>new Promise(resolve=>{finish=resolve;started();});
 f.api.generate=async()=>assert.fail('old search must not reach the model');
 const running=f.moments.tick(true);
 await began;
 f.moments.setWeb(false);
 finish([{title:'测试旧新闻',url:'https://example.org/old',content:'旧新闻内容'}]);
 await assert.rejects(running,/配置或连接已变化/);
 assert.deepEqual(f.calls,[]);
});
test('duplicate entire posts are skipped, user-requested endings remain available',async()=>{
 const f=fixture(),closing='知道以后再看纸飞机都有点不一样了';
 f.moments.save({...f.moments.state(),active:'测试',prompt:'用这个指定结尾：'+closing,topic:'日常',chance:0});
 const old='我今天的纸飞机歪打正着飞过沙发，'+closing+'。';
 f.store.setMeta('',{...f.moments.state(),history:[{at:100,status:'已发布',text:old}]});
 f.api.generate=async()=>({text:old});
 await assert.rejects(f.moments.tick(true),/重复/);
 assert.equal(f.calls.length,0);
 f.api.generate=async()=>({text:'我在抽屉里发现了小时候折的纸飞机，'+closing+'。'});
 const result=await f.moments.tick(true);
 assert.ok(result.text.endsWith(closing+'。'));
});

test('deleting an active dynamic profile selects a saved alternative; deleting the last pauses scheduling',()=>{
  const {moments,store}=fixture();
  const prior=moments.state();
  store.setMeta('',{...prior,profiles:{甲:'语气甲',乙:'语气乙'},active:'甲',enabled:true,next:100,history:[{status:'已发布',profile:'甲'}]});
  const next=moments.removeProfile('甲');
  assert.deepEqual(next.profiles,{乙:'语气乙'});
  assert.equal(next.active,'乙');
  assert.equal(next.enabled,true);
  assert.equal(next.next,100);
  const empty=moments.removeProfile('乙');
  assert.deepEqual(empty.profiles,{});
  assert.equal(empty.active,'');
  assert.equal(empty.enabled,false);
  assert.equal(empty.next,0);
  assert.deepEqual(empty.history,[{status:'已发布',profile:'甲'}]);
  assert.throws(()=>moments.removeProfile('__proto__'),/找不到/);
});
