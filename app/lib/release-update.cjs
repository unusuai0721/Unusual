'use strict';
const fs = require('node:fs');
const {createHash, randomUUID} = require('node:crypto');
const {createDownloadSource} = require('./download-source.cjs');
const repository = 'unusuai0721/Unusual';
const endpoint = 'https://api.github.com/repos/' + repository + '/releases/latest';

function newer(version, installed) {
  const other = installed.split('.').map(Number);
  for (const [i, part] of version.split('.').map(Number).entries()) {
    if (part !== other[i]) return part > other[i];
  }
  return false;
}

function createUpdater({version, fetchImpl, own, dir}) {
  let state = {phase:'idle', current:version}, release, job;
  const downloads=createDownloadSource(fetchImpl);
  const status = () => ({...state,downloadSources:downloads.status()});
  const run = fn => {
    if (job) return job;
    job = fn().catch(error => {
      state = {...state, phase:'error', error:String(error.message || error)};
      return status();
    }).finally(() => {job = null;});
    return job;
  };
  async function check() {
    return run(async () => {
      release = null;
      state = {phase:'checking', current:version};
      let data;
      try {
        const r = await fetchImpl(endpoint, {credentials:'omit',cache:'no-store',headers:{Accept:'application/vnd.github+json'},signal:AbortSignal.timeout(12000)});
        if (!r.ok) throw Error('HTTP '+r.status);
        data = await r.json();
      } catch {
        // Published 1.1.0 installer, verified against GitHub before pinning.
        if(!newer('1.1.0',version))throw Error('暂时无法连接 GitHub 检查新版，可稍后再试。');
        const name='Unusual-1.1.0-Windows-x64-Setup.exe';
        data={tag_name:'v1.1.0',assets:[{name,state:'uploaded',size:203628544,
          browser_download_url:'https://github.com/'+repository+'/releases/download/v1.1.0/'+name,
          digest:'sha256:280e75d547f1ec6d043a5d9c30223235ba52900424c4b0a17515a354c9a045d6'}]};
      }
      const latest = /^v(\d{1,6}\.\d{1,6}\.\d{1,6})$/.exec(data.tag_name)?.[1];
      if (!latest || data.draft || data.prerelease) throw Error('未找到正式版本');
      const filename = 'Unusual-'+latest+'-Windows-x64-Setup.exe';
      const url = 'https://github.com/'+repository+'/releases/download/'+data.tag_name+'/'+filename;
      const asset = data.assets?.find(a => a.name===filename && a.state==='uploaded' && a.browser_download_url===url);
      state = {current:version, latest, available:newer(latest,version), phase:'checked'};
      if (!state.available) return status();
      if (!asset || !/^sha256:[0-9a-f]{64}$/.test(asset.digest) || !Number.isSafeInteger(asset.size) || asset.size<1 || asset.size>1024**3) throw Error('新版缺少可校验的 Windows 安装包');
      release = {url, filename, size:asset.size, hash:asset.digest.slice(7)};
      state.total = asset.size;
      return status();
    });
  }
  async function download() {
    return run(async () => {
      if (!release) throw Error('请先检查更新');
      const {url,filename,size,hash} = release;
      const folder = 'downloads/updates/';
      dir('downloads/updates');
      const dest = own(folder+filename);
      state = {...state, phase:'downloading', received:0, total:size, error:''};
      if (fs.existsSync(dest)) {
        const digest = createHash('sha256');
        for await (const chunk of fs.createReadStream(dest)) digest.update(chunk);
        if (digest.digest('hex')===hash) {
          state = {...state,phase:'done',received:size,file:dest};
          return status();
        }
        await fs.promises.unlink(dest);
      }
      const temp = own(folder+'.'+randomUUID()+'.part');
      try {
        await downloads.download(url,temp,{size,limit:1024**3,hash,progress:data=>{
          state={...state,...data};
        }});
        await fs.promises.rename(temp,own(folder+filename));
        state = {...state,phase:'done',received:size,file:dest};
        return status();
      } finally {
        await fs.promises.rm(temp,{force:true});
      }
    });
  }
  async function verifiedInstaller(){
    if(job||state.phase!=='done'||!release)throw Error('请先完成下载与校验');
    const file=own('downloads/updates/'+release.filename);
    const digest=createHash('sha256');
    for await(const chunk of fs.createReadStream(file))digest.update(chunk);
    if(digest.digest('hex')!==release.hash)throw Error('安装包已改变，请重新下载');
    return file;
  }
  return {check,download,status,verifiedInstaller,chooseSource:downloads.choose,cancel:downloads.cancel};
}
module.exports = {createUpdater};
