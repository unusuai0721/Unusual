'use strict';
const fs = require('node:fs');
const { createHash } = require('node:crypto');
const { pipeline } = require('node:stream/promises');
const { Readable, Transform } = require('node:stream');

const SOURCES = [
  { id: 'auto', name: '自动切换线路' },
  { id: 'direct', name: 'GitHub 直连' },
  { id: 'ghfast', name: 'GHFast 镜像', prefix: 'https://ghfast.top/' },
  { id: 'ghproxy', name: 'GH-Proxy 镜像', prefix: 'https://gh-proxy.com/' },
];

function createDownloadSource(fetchImpl) {
  let selected = 'auto', revision = 0, controller, cancelled = false;
  function choose(id) {
    if (!SOURCES.some(item => item.id === id)) throw Error('下载线路无效');
    if (selected === id) return;
    selected = id;
    revision++;
    controller?.abort();
  }
  function cancel() { cancelled = true; controller?.abort(); }
  async function download(url, file, { limit, size, hash, progress = () => {} }) {
    const original = new URL(url);
    if (original.origin !== 'https://github.com' || original.search || original.hash ||
        !/^\/[^/]+\/[^/]+\/releases\/download\/[^/]+\/[^/]+$/.test(original.pathname)) throw Error('下载地址无效');
    cancelled = false;
    for (;;) {
      const current = revision;
      const choices = selected === 'auto' ? SOURCES.slice(1) : SOURCES.filter(item => item.id === selected);
      let lastError;
      for (const source of choices) {
        controller = new AbortController();
        const { signal } = controller;
        const abort = () => controller.abort();
        let timer, complete = false, received = 0;
        const started = Date.now();
        const touch = (delay = 15000) => { clearTimeout(timer); timer = setTimeout(abort, delay); };
        try {
          progress({ source: source.name, received: 0, rate: 0, total: size || 0 });
          touch(10000);
          const response = await fetchImpl((source.prefix || '') + url, { credentials: 'omit', signal, cache: 'no-store' });
          if (!response.ok || !response.body || response.status === 206) throw Error('HTTP ' + response.status);
          const advertised = Number(response.headers.get('content-length')) || 0;
          if (advertised > limit || (size && advertised && advertised !== size)) throw Error('文件大小与发布记录不符');
          if (/text\/html/i.test(response.headers.get('content-type') || '')) throw Error('线路返回了网页');
          const digest = createHash('sha256');
          const meter = new Transform({ transform(chunk, _encoding, done) {
            received += chunk.length;
            touch();
            if (received > (size || limit)) return done(Error('下载文件过大'));
            digest.update(chunk);
            progress({ source: source.name, received, rate: received * 1000 / Math.max(1000, Date.now() - started), total: size || advertised });
            done(null, chunk);
          } });
          await pipeline(Readable.fromWeb(response.body), meter, fs.createWriteStream(file, { flags: 'wx' }), { signal });
          if (!received || (size && received !== size) || digest.digest('hex') !== hash) throw Error('下载文件校验失败');
          complete = true;
          return;
        } catch (error) {
          lastError = source.name + '：' + (signal.aborted ? '连接或下载中断' : /^HTTP \d+$|^文件|^线路|^下载文件/.test(error.message) ? error.message : '下载失败');
        } finally {
          clearTimeout(timer);
          controller.abort();
          controller = null;
          if (!complete) await fs.promises.rm(file, { force: true });
        }
        if (cancelled || current !== revision) break;
      }
      if (cancelled) throw Error('下载已取消');
      if (current === revision) throw Error(lastError + '。可切换下载线路后重试。');
    }
  }
  return { download, choose, cancel, status: () => ({ selected, choices: SOURCES.map(({ id, name }) => ({ id, name })) }) };
}

module.exports = { createDownloadSource };
