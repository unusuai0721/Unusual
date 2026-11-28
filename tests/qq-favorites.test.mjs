import test from 'node:test';
import assert from 'node:assert/strict';
import {QqFavorites} from '../app/lib/qq-favorites.mjs';

test('QQ favorites preserve returned descriptions and original GIF data, with account-specific overrides',async t=>{
  let active='12345';
  const meta=new Map();
  const store={configView:{onebot:{}},getMeta:(key,fallback)=>meta.get(key)??fallback,setMeta:(key,value)=>meta.set(key,value)};
  const gif=Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7','base64');
  const source='https://p.qpic.cn/face/animated';
  t.mock.method(globalThis,'fetch',async url=>{assert.equal(String(url),source);return new Response(gif);});
  const list=new QqFavorites(store,async(_config,action)=>{
    if(action==='get_login_info')return {user_id:active};
    assert.equal(action,'fetch_custom_face_detail');
    return [{url:source,md5:'mine',desc:'捂脸，尴尬时使用'},{url:'https://127.0.0.1/forbidden'},{url:'https://gchat.qpic.cn/empty'}];
  },()=>active);
  const result=await list.sync();
  assert.equal(result.skipped,1);
  const item=result.items[0];
  assert.equal(item.description,'捂脸，尴尬时使用');
  assert.equal(list.items(true).length,1);
  assert.equal(JSON.stringify(result).includes('p.qpic.cn'),false);
  assert.equal((await list.segment(item.name)).data.file,'base64://'+gif.toString('base64'));
  list.set({name:item.name,description:'无语'});
  assert.equal(list.items(true)[0].description,'无语');
  active='98765';
  assert.deepEqual(list.items(),[]);
  await assert.rejects(list.segment(item.name));
  await list.sync();
  assert.equal(list.items(true)[0].description,'捂脸，尴尬时使用');
});
