import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { watch } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateLiveSnapshot } from './live-snapshot.mjs';

const source = fileURLToPath(new URL('../', import.meta.url));
const dist = join(source, 'dist', 'web-live');
// A copied server in a different worktree must never impersonate this entry.
const workspace = createHash('sha256').update(source.replaceAll('\\', '/').replace(/\/$/, '').toLowerCase()).digest('hex');
const port = Number(process.env.LIVE_GAME_PORT ?? 5195);
const mime = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.wav': 'audio/wav', '.txt': 'text/plain; charset=utf-8', '.woff2': 'font/woff2',
};

// Serve successful builds from immutable memory snapshots. Rebuilding dist cannot
// truncate a file still used by an active browser. Keep one previous snapshot.
let current, previous, serial = Date.now(), requested = 0, finished = 0, building = false;
let detail = '', debounce;
const clients = new Set();
const status = () => ({
  app: 'xiaobing-live-root', workspace, build: current?.version ?? null,
  phase: detail ? 'error' : building || requested !== finished ? 'building' : current ? 'ready' : 'starting',
  ...(detail && { detail }),
});
function sendStatus(res) { res.write(`data: ${JSON.stringify(status())}\n\n`); }
function notify() { for (const client of clients) sendStatus(client); }

async function snapshot(dir, prefix = '', files = new Map()) {
  await Promise.all((await readdir(dir, { withFileTypes: true })).map(async entry => {
    const absolute = join(dir, entry.name), path = prefix + entry.name;
    if (entry.isDirectory()) await snapshot(absolute, path + '/', files);
    else if (entry.isFile()) files.set(path, await readFile(absolute));
  }));
  return files;
}

function buildWeb() {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['tools/build.mjs', '--web-only'], {
      cwd: source, windowsHide: true, stdio: ['ignore','pipe','pipe'],
    });
    let log = '';
    for (const chunkStream of [child.stdout, child.stderr]) chunkStream.on('data', chunk => {
      log = (log + chunk).slice(-6144);
    });
    child.once('error', reject);
    child.once('close', code => code === 0 ? resolve() : reject(new Error(log.trim() || `Build exited with ${code}`)));
  });
}

async function rebuild() {
  if (building || finished === requested) return;
  building = true;
  detail = '';
  const generation = requested;
  notify();
  try {
    await buildWeb();
    const files = await snapshot(dist);
    validateLiveSnapshot(files);
    if (generation === requested) {
      previous = current;
      current = { version: ++serial, files };
      console.log(`Live game build ${serial} ready`);
    }
  } catch (error) {
    if (generation === requested) {
      detail = String(error.message ?? error).slice(-1600);
      console.error(detail);
    }
  } finally {
    finished = generation;
    building = false;
    if (requested !== generation) schedule();
    notify();
  }
}

function schedule() {
  clearTimeout(debounce);
  debounce = setTimeout(rebuild, 180);
}
function changed() { requested++; schedule(); }

const saveHandoff = `<script>
(() => {
  const prefix = '#file-save=';
  if (!location.hash.startsWith(prefix)) return;
  try {
    const encoded = location.hash.slice(prefix.length);
    if (encoded.length > 2000) return;
    const save = JSON.parse(decodeURIComponent(encoded));
    if (save.scientist === true) localStorage.setItem('xiaobing.story.scientist.v1', '1');
    if (save.brawler === true) localStorage.setItem('xiaobing.story.brawler.v1', '1');
    const audioKey = 'xiaobing-sanguo:audio-settings';
    if (!localStorage.getItem(audioKey) && typeof save.settings === 'string' && save.settings.length <= 600) {
      const old = JSON.parse(save.settings);
      if (['music', 'effects'].every(channel => typeof old?.[channel]?.enabled === 'boolean' &&
        Number.isFinite(old[channel].volume) && old[channel].volume >= 0 && old[channel].volume <= 100)) {
        localStorage.setItem(audioKey, save.settings);
      }
    }
    if (!localStorage.getItem(audioKey) && save.mute === true) localStorage.setItem('xiaobing-sanguo:sound-muted', '1');
  } catch { /* Do not let an unavailable or invalid local save stop the game. */ }
  finally { history.replaceState(null, '', location.pathname + location.search); }
})();
</script>`;

const reloadClient = version => `<script>
(() => {
  const notice = document.createElement('div');
  notice.setAttribute('role', 'status');
  notice.style.cssText = 'display:none;position:fixed;z-index:10000;left:50%;top:10px;transform:translateX(-50%);width:min(92vw,550px);padding:10px;border-radius:7px;background:#412b28;color:#fff8e9;font:14px system-ui;white-space:pre-wrap';
  document.body.appendChild(notice);
  const changes = new EventSource('/__live/events');
  changes.onmessage = event => {
    const info = JSON.parse(event.data);
    if (info.build && info.build !== ${version}) { changes.close(); location.reload(); return; }
    notice.style.display = info.phase === 'error' ? 'block' : 'none';
    if (info.phase === 'error') notice.textContent = '构建失败：当前保留上一份可运行版本。修复后会自动刷新。\\n' + info.detail;
  };
  changes.onerror = () => {
    notice.style.display = 'block';
    notice.textContent = '实时更新服务已断开，当前画面不会同步。恢复连接后会自动刷新。';
  };
})();
</script>`;

const localHost = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
const server = createServer((req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (!localHost.has(req.headers.host) || !['GET', 'HEAD'].includes(req.method)) {
    res.writeHead(403).end(); return;
  }
  let path;
  try { path = decodeURIComponent(new URL(req.url, `http://127.0.0.1:${port}`).pathname); }
  catch { res.writeHead(400).end(); return; }
  if (path === '/__live/status') {
    res.setHeader('Access-Control-Allow-Origin', '*');
    const { detail: _diagnostics, ...summary } = status();
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' }).end(JSON.stringify(summary));
    return;
  }
  if (path === '/__live/events') {
    res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8' });
    clients.add(res); sendStatus(res);
    res.on('close', () => clients.delete(res));
    return;
  }
  if (path === '/') {
    if (!current || building || requested !== finished || detail) {
      res.writeHead(503, { 'content-type': 'text/html; charset=utf-8' }).end(
        '<meta charset=utf-8><meta http-equiv=refresh content=2><title>小兵三国</title><p>尚无可运行构建。实时服务会在源码保存后重试。</p>');
      return;
    }
    const html = current.files.get('index.html').toString('utf8')
      .replace('<head>', `<head><base href="/v/${current.version}/">${saveHandoff}`)
      .replace('</body>', `${reloadClient(current.version)}</body>`);
    res.writeHead(200, { 'content-type': mime['.html'] }).end(req.method === 'HEAD' ? undefined : html);
    return;
  }
  const match = /^\/v\/(\d+)\/(.+)$/.exec(path);
  const version = match && Number(match[1]);
  const files = version === current?.version ? current.files : version === previous?.version ? previous.files : undefined;
  const bytes = match && files?.get(match[2]);
  if (!bytes) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': mime[extname(path)] ?? 'application/octet-stream', 'content-length': bytes.length })
    .end(req.method === 'HEAD' ? undefined : bytes);
});

server.listen(port, '127.0.0.1', () => {
  const watchers = ['src', 'assets', 'web', 'tools'].map(name => watch(join(source, name), { recursive: true }, changed));
  for (const watcher of watchers) watcher.on('error', error => console.error('Source watch failed:', error));
  // Watch the root instead of individual files, including atomic saves in editors.
  watchers.push(watch(source, (_, name) => { if (name === 'audio-credits.txt' || name === 'package.json') changed(); }));
  console.log(`Canonical local game: http://127.0.0.1:${port}/`);
  changed();
});
