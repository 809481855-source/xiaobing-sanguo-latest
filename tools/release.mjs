// 《小兵三国》提交 / 推送源码 / 发布 H5 的统一入口。
// 用法见 .agents/skills/xiaobing-release-push/SKILL.md。
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE_REPO = '809481855-source/xiaobing-sanguo';
const SOURCE_BRANCH = 'master';
const SITE_REPO = '809481855-source/xiaobing-sanguo-play';
const SITE_BRANCH = 'main';
const SITE_URL = 'https://809481855-source.github.io/xiaobing-sanguo-play/';
const WORK = join(ROOT, 'temp', 'release');
const SOURCE_WORKTREE = join(WORK, 'source');
const BUILD_WORKTREE = join(WORK, 'build');
const NPM = process.platform === 'win32' ? 'npm.cmd' : 'npm';

const sha256 = data => createHash('sha256').update(data).digest('hex');
const blobSha = data => createHash('sha1').update(`blob ${data.length}\0`).update(data).digest('hex');
const isAssetPath = path => path.startsWith('assets/') || path.startsWith('optimized/') ||
  /^battle-assets-[a-f0-9]{16}\.bin$/.test(path);

function git(args, { cwd = ROOT, allowFail = false } = {}) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 1 << 28 });
  if (result.status !== 0) {
    if (allowFail) return null;
    throw new Error(`git ${args.join(' ')} 失败：${(result.stderr || result.stdout || '').trim()}`);
  }
  return (result.stdout || '').trim();
}

function npmRun(script, cwd) {
  console.log(`\n$ ${NPM} run ${script}  (${cwd})`);
  const result = spawnSync(NPM, ['run', script], { cwd, stdio: 'inherit', shell: process.platform === 'win32' });
  if (result.status !== 0) throw new Error(`npm run ${script} 未通过（退出码 ${result.status}），停止发布`);
}

// 优先跑完整 npm run check；当前正式源码的微信分包已超出 30 MiB 上限，
// 这种情况退化为类型检查 + 全量测试，并在日志里如实说明。
function validate(directory) {
  console.log(`\n$ ${NPM} run check  (${directory})`);
  const result = spawnSync(NPM, ['run', 'check'], { cwd: directory, encoding: 'utf8', shell: process.platform === 'win32', maxBuffer: 1 << 28 });
  if (result.status === 0) return 'check';
  const output = `${result.stdout || ''}${result.stderr || ''}`;
  if (/WeChat package exceeds size limits/.test(output)) {
    console.log('微信分包体积校验在当前正式源码上失败（与本次改动无关），改为执行类型检查 + 全量测试。');
    console.log(output.trim().split('\n').slice(-3).join('\n'));
    npmRun('typecheck', directory);
    npmRun('test', directory);
    return 'web';
  }
  console.log(output.trim().split('\n').slice(-30).join('\n'));
  throw new Error('npm run check 未通过，停止发布');
}

// 只构建 Web 产物（dist/web-live），跳过超限的微信分包。
function buildWeb(directory) {
  const target = join(directory, 'dist', 'web-live');
  rmSync(target, { recursive: true, force: true });
  console.log(`\n$ node tools/build.mjs --web-only  (${directory})`);
  const result = spawnSync(process.execPath, ['tools/build.mjs', '--web-only'], { cwd: directory, stdio: 'inherit' });
  if (result.status !== 0) throw new Error('Web 构建失败，停止发布');
  if (!existsSync(join(target, 'index.html'))) throw new Error('Web 构建没有产出 dist/web-live/index.html');
  return target;
}

function walk(directory, prefix = '') {
  return readdirSync(directory, { withFileTypes: true })
    .flatMap(entry => entry.isDirectory()
      ? walk(join(directory, entry.name), `${prefix}${entry.name}/`)
      : [`${prefix}${entry.name}`]);
}

function readToken() {
  for (const key of ['GITHUB_TOKEN', 'GH_TOKEN']) {
    const value = process.env[key];
    if (value && value.trim()) return value.trim();
  }
  const result = spawnSync('gh', ['auth', 'token'], { encoding: 'utf8' });
  if (result.status === 0 && result.stdout.trim()) return result.stdout.trim();
  throw new Error('缺少 GitHub 令牌：请先 gh auth login，或设置 GITHUB_TOKEN / GH_TOKEN 环境变量');
}

const TOKEN = readToken();

async function api(path, { method = 'GET', body, retries = 6 } = {}) {
  const url = path.startsWith('http') ? path : `https://api.github.com/${path}`;
  for (let attempt = 1; ; attempt += 1) {
    try {
      const response = await fetch(url, {
        method,
        headers: {
          Authorization: `Bearer ${TOKEN}`,
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': 'xiaobing-release',
          'Content-Type': 'application/json',
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      if (response.status === 204) return null;
      const text = await response.text();
      if (!response.ok) {
        const error = new Error(`${method} ${path} → HTTP ${response.status} ${text.slice(0, 300)}`);
        error.status = response.status;
        throw error;
      }
      return text ? JSON.parse(text) : null;
    } catch (error) {
      const fatal = error.status && ![408, 429, 500, 502, 503, 504].includes(error.status);
      if (fatal || attempt > retries) throw error;
      console.log(`  接口重试 ${attempt}/${retries}：${String(error.message).slice(0, 140)}`);
      await sleep(1200 * attempt);
    }
  }
}

// GitHub Pages 对 Node 自带 fetch 会返回错误的 404，本机统一用 curl 读取线上内容。
function download(url, target) {
  mkdirSync(WORK, { recursive: true });
  if (process.platform === 'win32') {
    const result = spawnSync('curl.exe', ['-sS', '--max-time', '90', '-H', 'Cache-Control: no-cache', '-o', target, '-w', '%{http_code}', url], { encoding: 'utf8' });
    if (result.error) throw new Error(`curl.exe 调用失败：${result.error.message}`);
    const status = Number((result.stdout || '').trim().slice(-3));
    if (!Number.isFinite(status)) throw new Error(`curl.exe 返回异常：${(result.stderr || '').trim().slice(0, 140)}`);
    return status;
  }
  return fetch(url, { cache: 'no-store' }).then(async response => {
    writeFileSync(target, Buffer.from(await response.arrayBuffer()));
    return response.status;
  });
}

async function getText(url) {
  const target = join(WORK, 'http.txt');
  const status = download(`${url}${url.includes('?') ? '&' : '?'}cb=${Date.now()}`, target);
  if (status !== 200) throw new Error(`${url} → HTTP ${status}`);
  return readFileSync(target, 'utf8');
}

function getSize(url) {
  const target = join(WORK, 'http.bin');
  const status = download(`${url}${url.includes('?') ? '&' : '?'}cb=${Date.now()}`, target);
  if (status !== 200) throw new Error(`${url} → HTTP ${status}`);
  return readFileSync(target).length;
}

const remoteHead = async () =>
  (await api(`repos/${SOURCE_REPO}/git/ref/heads/${SOURCE_BRANCH}`)).object.sha;

function syncOrigin(remote) {
  let origin = git(['rev-parse', `origin/${SOURCE_BRANCH}`], { allowFail: true });
  if (origin === remote) return remote;
  console.log(`本地 origin/${SOURCE_BRANCH} 与远端不一致（${String(origin).slice(0, 7)} → ${remote.slice(0, 7)}），先 git fetch`);
  git(['fetch', '--no-tags', 'origin', `${SOURCE_BRANCH}:refs/remotes/origin/${SOURCE_BRANCH}`], { allowFail: true });
  origin = git(['rev-parse', `origin/${SOURCE_BRANCH}`], { allowFail: true });
  if (origin === remote) return remote;
  // 本机到 github.com 的直连会间歇超时；远端提交已存在本地时直接对齐引用。
  if (git(['cat-file', '-e', `${remote}^{commit}`], { allowFail: true }) !== null) {
    git(['update-ref', `refs/remotes/origin/${SOURCE_BRANCH}`, remote]);
    console.log('无法 git fetch，但远端提交已在本地，直接对齐 origin 引用');
    return remote;
  }
  throw new Error(`无法同步远端 ${remote.slice(0, 7)}：请先手动运行 git fetch origin 再重试`);
}

function prepareWorktree(directory, ref) {
  if (!existsSync(join(ROOT, 'node_modules'))) throw new Error('缺少 node_modules：先在项目根目录运行 npm ci');
  git(['worktree', 'prune']);
  if (existsSync(join(directory, '.git'))) {
    git(['reset', '--hard', '--quiet'], { cwd: directory });
    git(['clean', '-fdx', '-e', 'node_modules', '--quiet'], { cwd: directory });
    git(['checkout', '--detach', '--force', '--quiet', ref], { cwd: directory });
  } else {
    rmSync(directory, { recursive: true, force: true });
    mkdirSync(dirname(directory), { recursive: true });
    git(['worktree', 'add', '--detach', directory, ref]);
  }
  const modules = join(directory, 'node_modules');
  if (!existsSync(modules)) symlinkSync(join(ROOT, 'node_modules'), modules, 'junction');
  console.log(`干净工作树：${directory} @ ${ref.slice(0, 7)}`);
}

function copyInto(directory, relative) {
  const from = join(ROOT, relative);
  const to = join(directory, relative);
  if (existsSync(from)) {
    rmSync(to, { recursive: true, force: true });
    mkdirSync(dirname(to), { recursive: true });
    cpSync(from, to, { recursive: true });
    console.log(`  覆盖 ${relative}`);
  } else if (existsSync(to)) {
    rmSync(to, { recursive: true, force: true });
    console.log(`  删除 ${relative}`);
  } else {
    console.log(`  跳过（两边都没有）${relative}`);
  }
}

async function status() {
  const remote = await remoteHead();
  const origin = git(['rev-parse', `origin/${SOURCE_BRANCH}`], { allowFail: true });
  const behind = Number(git(['rev-list', '--count', `HEAD..origin/${SOURCE_BRANCH}`], { allowFail: true }) || 0);
  const ahead = Number(git(['rev-list', '--count', `origin/${SOURCE_BRANCH}..HEAD`], { allowFail: true }) || 0);
  const changes = git(['status', '--porcelain']).split('\n').filter(Boolean);
  const counts = changes.reduce((map, line) => map.set(line.slice(0, 2), (map.get(line.slice(0, 2)) || 0) + 1), new Map());
  console.log(`本地 HEAD      ${git(['rev-parse', '--short', 'HEAD'])}`);
  console.log(`origin/master  ${String(origin).slice(0, 7)}  远端 master ${remote.slice(0, 7)}${origin === remote ? '（同步）' : '（需要 git fetch）'}`);
  console.log(`本地落后 ${behind} 个提交，领先 ${ahead} 个提交`);
  console.log(`未提交改动     ${changes.length} 项 ${[...counts].map(([key, value]) => `${JSON.stringify(key)}:${value}`).join(' ')}`);
  try {
    const version = JSON.parse(await getText(`${SITE_URL}version.json`));
    console.log(`线上版本       bundle ${version.bundle}  source ${String(version.sourceCommit).slice(0, 7)}  asset ${String(version.assetCommit).slice(0, 7)}  ${version.builtAt}`);
    console.log(`线上链接       ${SITE_URL}?v=${String(version.sourceCommit).slice(0, 7)}`);
    console.log(`与远端源码一致 ${version.sourceCommit === remote ? '是' : '否，需要重新发布'}`);
  } catch (error) {
    console.log(`线上版本读取失败：${error.message}`);
  }
  if (behind > 0) {
    console.log('\n注意：本工作区落后远端，禁止直接整树提交推送；请用 `source --files <本轮文件>` 在干净工作树里隔离提交。');
  }
}

// 本机到 github.com 的直连会间歇超时；失败时用 GitHub API 原样重放本地提交。
async function pushSourceCommit(directory, commit) {
  try {
    git(['push', 'origin', `HEAD:${SOURCE_BRANCH}`], { cwd: directory });
    return;
  } catch (error) {
    console.log(`git push 直连失败（${String(error.message).split('\n')[0].slice(0, 90)}），改用 GitHub API 推送同一个提交`);
  }
  const parent = git(['rev-parse', 'HEAD^'], { cwd: directory });
  const repo = `repos/${SOURCE_REPO}`;
  const current = (await api(`${repo}/git/ref/heads/${SOURCE_BRANCH}`)).object.sha;
  if (current === commit) return;
  if (current !== parent) throw new Error(`远端 ${SOURCE_BRANCH} 已被推进到 ${current.slice(0, 7)}，本次没有推送`);
  const parentCommit = await api(`${repo}/git/commits/${parent}`);
  const listing = await api(`${repo}/git/trees/${parentCommit.tree.sha}?recursive=1`);
  const known = new Set(listing.tree.filter(item => item.type === 'blob').map(item => item.sha));
  const entries = [];
  for (const line of git(['diff-tree', '--no-commit-id', '--name-status', '-r', parent, commit], { cwd: directory }).split('\n').filter(Boolean)) {
    const [status, path] = line.split('\t');
    if (status === 'D') {
      entries.push({ path, mode: '100644', type: 'blob', sha: null });
      continue;
    }
    const bytes = spawnSync('git', ['show', `${commit}:${path}`], { cwd: directory, maxBuffer: 1 << 28 }).stdout;
    const sha = blobSha(bytes);
    if (!known.has(sha)) {
      const blob = await api(`${repo}/git/blobs`, { method: 'POST', body: { content: bytes.toString('base64'), encoding: 'base64' } });
      if (blob.sha !== sha) throw new Error(`GitHub 返回的 blob 与本地内容不一致：${path}`);
      known.add(sha);
    }
    entries.push({ path, mode: '100644', type: 'blob', sha });
  }
  const tree = await api(`${repo}/git/trees`, { method: 'POST', body: { base_tree: parentCommit.tree.sha, tree: entries } });
  if (tree.sha !== git(['rev-parse', `${commit}^{tree}`], { cwd: directory })) throw new Error('重建的文件树与本地提交不一致，取消推送');
  const info = git(['show', '-s', '--format=%an%n%ae%n%aI%n%cn%n%ce%n%cI%n%B', commit], { cwd: directory }).split('\n');
  const [an, ae, ad, cn, ce, cd, ...body] = info;
  const created = await api(`${repo}/git/commits`, {
    method: 'POST',
    body: {
      message: `${body.join('\n').trim()}\n`,
      tree: tree.sha,
      parents: [parent],
      author: { name: an, email: ae, date: ad },
      committer: { name: cn, email: ce, date: cd },
    },
  });
  if (created.sha !== commit) throw new Error('GitHub 生成的提交哈希与本地不一致，取消推送');
  await api(`${repo}/git/refs/heads/${SOURCE_BRANCH}`, { method: 'PATCH', body: { sha: commit, force: false } });
}

// 以本地工作区为准镜像整棵源码树：清空干净工作树后按本地当前文件重建。
const MIRROR_SKIP = new Set(['.git', 'node_modules', 'dist', 'output', 'temp', 'preview', '.screenshots',
  '.trae-html-share-packages', '打开游戏.html']);

function mirrorFromWorkspace(directory) {
  for (const name of readdirSync(directory)) {
    if (name === '.git' || name === 'node_modules') continue;
    rmSync(join(directory, name), { recursive: true, force: true });
  }
  for (const name of readdirSync(ROOT)) {
    if (MIRROR_SKIP.has(name)) continue;
    cpSync(join(ROOT, name), join(directory, name), {
      recursive: true,
      filter: source => !source.includes('node_modules'),
    });
  }
  console.log(`已按本地工作区镜像源码树：${directory}`);
}

async function source({ files, message, skipCheck, dryRun, mirror }) {
  if (!mirror && !files.length) throw new Error('请用 --files 或 --files-from 指定本轮授权的文件或目录；本项目不允许整树提交');
  if (!message && !dryRun) throw new Error('请用 --message 提供提交说明');
  const remote = syncOrigin(await remoteHead());
  prepareWorktree(SOURCE_WORKTREE, remote);
  if (mirror) mirrorFromWorkspace(SOURCE_WORKTREE);
  for (const relative of files) copyInto(SOURCE_WORKTREE, relative);
  const changes = git(['status', '--porcelain'], { cwd: SOURCE_WORKTREE });
  if (!changes) {
    console.log('\n这些路径与远端一致，没有需要提交的内容。');
    return remote;
  }
  if (!skipCheck) validate(SOURCE_WORKTREE);
  if (dryRun) {
    console.log(`\n[dry-run] ${SOURCE_WORKTREE} 中待提交 ${changes.split('\n').length} 项，未提交、未推送：`);
    console.log(changes);
    return remote;
  }
  git(['add', '-A'], { cwd: SOURCE_WORKTREE });
  git(['commit', '--quiet', '-m', message], { cwd: SOURCE_WORKTREE });
  const commit = git(['rev-parse', 'HEAD'], { cwd: SOURCE_WORKTREE });
  await pushSourceCommit(SOURCE_WORKTREE, commit);
  git(['update-ref', `refs/remotes/origin/${SOURCE_BRANCH}`, commit]);
  console.log(`\n源码已推送 ${commit.slice(0, 7)} → ${SOURCE_REPO} ${SOURCE_BRANCH}`);
  return commit;
}

function injectMirror(html, assetCommit) {
  const mirror = `https://cdn.jsdelivr.net/gh/${SITE_REPO}@${assetCommit}/`;
  const fallback = `https://raw.githubusercontent.com/${SITE_REPO}/${assetCommit}/`;
  return html
    .replace(/\s*<meta name="battle-assets-mirror"[^>]*>/g, '')
    .replace(/\s*<meta name="battle-assets-mirror-fallback"[^>]*>/g, '')
    .replace('</head>', `  <meta name="battle-assets-mirror" content="${mirror}">\n` +
      `  <meta name="battle-assets-mirror-fallback" content="${fallback}">\n</head>`);
}

async function publishSite({ distDir, sourceCommit }) {
  const repo = `repos/${SITE_REPO}`;
  const html = readFileSync(join(distDir, 'index.html'), 'utf8');
  const bundle = html.match(/src="(game-[a-f0-9]{16}\.js)"/)?.[1];
  if (!bundle) throw new Error('dist/web/index.html 缺少带哈希的 game-<hash>.js 入口，构建不完整');
  const bundleBytes = readFileSync(join(distDir, bundle));
  if (`game-${sha256(bundleBytes).slice(0, 16)}.js` !== bundle) throw new Error('入口脚本内容与文件名哈希不一致');
  const packsText = html.match(/<script id="startup-asset-packs" type="application\/json">([^<]+)<\/script>/)?.[1];
  const packs = packsText ? [...new Set(Object.values(JSON.parse(packsText)))] : [];
  for (const pack of packs) {
    const bytes = readFileSync(join(distDir, pack));
    if (pack !== `battle-assets-${sha256(bytes).slice(0, 16)}.bin`) throw new Error(`资源包与文件名哈希不一致：${pack}`);
  }

  const files = walk(distDir);
  const assetPaths = files.filter(isAssetPath);
  const entryPaths = [...files.filter(path => !isAssetPath(path)), 'version.json'];

  let head = (await api(`${repo}/git/ref/heads/${SITE_BRANCH}`)).object.sha;
  let baseCommit = await api(`${repo}/git/commits/${head}`);
  let listing = await api(`${repo}/git/trees/${baseCommit.tree.sha}?recursive=1`);
  if (listing.truncated) throw new Error('线上仓库文件过多，无法一次读取文件树');
  const remoteBlobs = new Map(listing.tree.filter(item => item.type === 'blob').map(item => [item.path, item.sha]));
  const knownBlobs = new Set(remoteBlobs.values());

  async function treeEntries(paths, content) {
    const queue = [...paths];
    const entries = [];
    let uploaded = 0;
    await Promise.all(Array.from({ length: 4 }, async () => {
      for (;;) {
        const path = queue.shift();
        if (!path) return;
        const bytes = content(path);
        const sha = blobSha(bytes);
        if (remoteBlobs.get(path) !== sha) {
          if (!knownBlobs.has(sha)) {
            const blob = await api(`${repo}/git/blobs`, { method: 'POST', body: { content: bytes.toString('base64'), encoding: 'base64' } });
            if (blob.sha !== sha) throw new Error(`GitHub 返回的 blob 与本地内容不一致：${path}`);
            knownBlobs.add(sha);
          }
          entries.push({ path, mode: '100644', type: 'blob', sha });
          uploaded += 1;
          if (uploaded % 20 === 0) console.log(`  已上传 ${uploaded} 个变更文件…`);
        }
      }
    }));
    entries.sort((a, b) => a.path.localeCompare(b.path, 'en'));
    return entries;
  }

  async function commit(parent, entries, message) {
    const tree = await api(`${repo}/git/trees`, { method: 'POST', body: { base_tree: parent.tree.sha, tree: entries } });
    return api(`${repo}/git/commits`, { method: 'POST', body: { message, tree: tree.sha, parents: [parent.sha] } });
  }

  async function moveRef(parentSha, nextSha) {
    const current = (await api(`${repo}/git/ref/heads/${SITE_BRANCH}`)).object.sha;
    if (current !== parentSha) throw new Error(`线上 ${SITE_BRANCH} 已被推进到 ${current.slice(0, 7)}，本次未覆盖`);
    await api(`${repo}/git/refs/heads/${SITE_BRANCH}`, { method: 'PATCH', body: { sha: nextSha, force: false } });
  }

  const assetEntries = await treeEntries(assetPaths, path => readFileSync(join(distDir, path)));
  let assetCommit = head;
  if (assetEntries.length) {
    console.log(`发布资源 ${assetEntries.length} 个文件…`);
    const commitObject = await commit(baseCommit, assetEntries, `Publish game assets from ${sourceCommit.slice(0, 7)}`);
    await moveRef(head, commitObject.sha);
    assetCommit = commitObject.sha;
    head = assetCommit;
    baseCommit = await api(`${repo}/git/commits/${head}`);
    console.log(`资源提交 ${assetCommit.slice(0, 7)}`);
  } else {
    console.log('资源无变化，沿用当前资源提交');
  }

  const version = {
    includesUncommittedChanges: false,
    bundle,
    sourceCommit,
    assetCommit,
    builtAt: new Date().toISOString(),
  };
  const contentFor = path => {
    if (path === 'index.html') return Buffer.from(injectMirror(html, assetCommit));
    if (path === 'version.json') return Buffer.from(`${JSON.stringify(version)}\n`);
    return readFileSync(join(distDir, path));
  };
  const entryEntries = await treeEntries(entryPaths, contentFor);
  const siteCommit = await commit(baseCommit, entryEntries, `Publish game build from ${sourceCommit.slice(0, 7)}`);
  await moveRef(head, siteCommit.sha);
  console.log(`站点提交 ${siteCommit.sha.slice(0, 7)}（${entryEntries.length} 个入口文件）`);

  const note = { sourceCommit, assetCommit, siteCommit: siteCommit.sha, bundle, packs, builtAt: version.builtAt };
  mkdirSync(WORK, { recursive: true });
  writeFileSync(join(WORK, 'published.json'), `${JSON.stringify(note, null, 2)}\n`);
  return { ...note, previous: head, bundleSize: bundleBytes.length };
}

async function verifyOnline({ sourceCommit, assetCommit, bundle, bundleSize, packs }) {
  const deadline = Date.now() + 6 * 60 * 1000;
  console.log('\n等待 GitHub Pages 切换到新版本…');
  while (Date.now() < deadline) {
    try {
      const version = JSON.parse(await getText(`${SITE_URL}version.json`));
      if (version.bundle === bundle && version.sourceCommit === sourceCommit) {
        const entry = await getText(SITE_URL);
        if (!entry.includes(bundle)) throw new Error('入口页仍是旧脚本');
        if (!entry.includes(`@${assetCommit}/`)) throw new Error('入口页镜像地址未更新');
        if (getSize(`${SITE_URL}${bundle}`) !== bundleSize) throw new Error('入口脚本尚未就位');
        if (packs.length) getSize(`${SITE_URL}${packs[0]}`);
        return true;
      }
      console.log(`  线上仍是 ${version.bundle}（source ${String(version.sourceCommit).slice(0, 7)}），继续等待`);
    } catch (error) {
      console.log(`  核验重试：${error.message}`);
    }
    await sleep(15000);
  }
  return false;
}

async function publish({ skipCheck }) {
  const remote = syncOrigin(await remoteHead());
  prepareWorktree(BUILD_WORKTREE, remote);
  let distDir;
  if (skipCheck) {
    distDir = buildWeb(BUILD_WORKTREE);
  } else {
    const mode = validate(BUILD_WORKTREE);
    distDir = mode === 'check' ? join(BUILD_WORKTREE, 'dist', 'web') : buildWeb(BUILD_WORKTREE);
  }
  if (!existsSync(join(distDir, 'index.html'))) throw new Error('构建没有产出可发布的 index.html');

  const published = await publishSite({ distDir, sourceCommit: remote });
  const verified = await verifyOnline(published);
  const link = `${SITE_URL}?v=${remote.slice(0, 7)}`;
  console.log(`\n源码提交 ${remote.slice(0, 7)}｜站点提交 ${published.siteCommit.slice(0, 7)}｜回滚点 ${published.previous.slice(0, 7)}`);
  if (!verified) {
    console.log('线上核验超时：Pages 尚未切换到新版本，请稍后重跑 `node tools/release.mjs verify` 再对外发链接。');
    process.exitCode = 1;
    return;
  }
  console.log(`\n微信可直接打开的 H5 链接：\n${link}`);
}

async function verify() {
  const version = JSON.parse(await getText(`${SITE_URL}version.json`));
  const size = getSize(`${SITE_URL}${version.bundle}`);
  console.log(`线上 version.json：${JSON.stringify(version)}`);
  console.log(`入口脚本 ${version.bundle}：${size} 字节`);
  console.log(`微信可打开的 H5 链接：\n${SITE_URL}?v=${String(version.sourceCommit).slice(0, 7)}`);
}

function parseArgs(argv) {
  const hasCommand = argv[0] !== undefined && !argv[0].startsWith('--');
  const options = { command: hasCommand ? argv[0] : 'status', files: [], message: '', skipCheck: false, dryRun: false };
  for (let index = hasCommand ? 1 : 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--files') {
      while (argv[index + 1] && !argv[index + 1].startsWith('--')) options.files.push(argv[++index]);
    } else if (arg === '--files-from') {
      const listFile = argv[++index];
      options.files.push(...readFileSync(listFile, 'utf8').split(/\r?\n/).map(line => line.trim()).filter(Boolean));
    } else if (arg === '--message') options.message = argv[++index] || '';
    else if (arg === '--skip-check') options.skipCheck = true;
    else if (arg === '--new-repo') options.newRepo = argv[++index] || '';
    else if (arg === '--ignore-missing-reference') options.ignoreMissingReference = true;
    else if (arg === '--dry-run') options.dryRun = true;
    else if (arg === '--mirror') options.mirror = true;
    else if (arg === '--help' || arg === '-h') options.command = 'help';
    else throw new Error(`未知参数：${arg}`);
  }
  return options;
}

function help() {
  console.log(`用法：
  node tools/release.mjs status
  node tools/release.mjs source --files <路径…> --message "说明" [--skip-check] [--dry-run]
  node tools/release.mjs source --files-from <清单文件> --message "说明"
  node tools/release.mjs publish [--skip-check]
  node tools/release.mjs release --files <路径…> --message "说明"
  node tools/release.mjs verify`);
}

const options = parseArgs(process.argv.slice(2));
try {
  if (options.command === 'status') await status();
  else if (options.command === 'source') {
    if (options.newRepo) await (await import('./release-new-repo.mjs')).sourceNewRepository(options, api);
    else await source(options);
  }
  else if (options.command === 'publish') await publish(options);
  else if (options.command === 'release') {
    await source(options);
    await publish({ skipCheck: true });
  } else if (options.command === 'verify') await verify();
  else help();
} catch (error) {
  console.error(`\n失败：${error.message}`);
  process.exitCode = 1;
}
