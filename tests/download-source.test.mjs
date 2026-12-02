import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import pane from '../app/lib/download-source.cjs';

const url='https://github.com/org/repo/releases/download/v1.0.0/setup.exe';
const bytes=Buffer.from('known executable bytes');
const config={limit:1000,size:bytes.length,hash:createHash('sha256').update(bytes).digest('hex')};
async function temporary(t){
  const root=await fs.mkdtemp(path.resolve('tests/.download-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  return path.join(root,'asset.part');
}
test('automatic download tries the next configured source after bad bytes and server errors',async t=>{
  const file=await temporary(t);
  const called=[];
  const client=pane.createDownloadSource(async(address,options)=>{
    assert.equal(options.credentials,'omit');
    called.push(address);
    if(address===url)return new Response('unavailable',{status:503});
    if(address.startsWith('https://ghfast.top/'))return new Response(Buffer.alloc(bytes.length));
    return new Response(bytes);
  });
  await client.download(url,file,config);
  assert.deepEqual(called,[url,'https://ghfast.top/'+url,'https://gh-proxy.com/'+url]);
  assert.deepEqual(await fs.readFile(file),bytes);
});
test('switching a waiting connection aborts and uses the newly selected source',async t=>{
  const file=await temporary(t);
  let started;
  const connecting=new Promise(resolve=>{started=resolve;});
  const client=pane.createDownloadSource((address,{signal})=>{
    if(address===url)return new Promise((_resolve,reject)=>{
      signal.addEventListener('abort',()=>reject(Error('cancelled')),{once:true});
      started();
    });
    assert.equal(address,'https://gh-proxy.com/'+url);
    return new Response(bytes);
  });
  client.choose('direct');
  const download=client.download(url,file,config);
  await connecting;
  client.choose('ghproxy');
  await download;
  assert.equal(client.status().selected,'ghproxy');
  assert.deepEqual(await fs.readFile(file),bytes);
  assert.throws(()=>client.choose('http://127.0.0.1/private'),/无效/);
});


test('switching after bytes arrive discards the partial stream and verifies the replacement',async t=>{
  const file=await temporary(t);
  let received=false;
  const client=pane.createDownloadSource(async address=>{
    if(address===url)return new Response(new ReadableStream({start(controller){controller.enqueue(bytes.subarray(0,3));}}));
    assert.equal(address,'https://ghfast.top/'+url);
    return new Response(bytes);
  });
  client.choose('direct');
  await client.download(url,file,{...config,progress:state=>{
    if(state.received===3&&!received){received=true;client.choose('ghfast');}
  }});
  assert.equal(received,true);
  assert.deepEqual(await fs.readFile(file),bytes);
});
