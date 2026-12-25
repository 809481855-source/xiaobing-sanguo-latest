import { build, context } from 'esbuild';
import { createHash } from 'node:crypto';
import webVariants from '../web/optimized/manifest.json' with { type: 'json' };
import { RUNTIME_RESOURCES } from '../src/resources.ts';
import { soldierPreviewConfig } from './soldier-preview.mjs';
import { verifyRecruitAtlasSources } from './verify-recruit-atlases.mjs';
import { STORY_PACKAGE, BACKGROUND_PACKAGES } from '../src/platform/wechat-package.ts';
import { cp, copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { copyRuntimeAssets, inspectAssets, packRuntimeAssets, pruneWebBuildArtifacts, projectRoot as base, validateWechatPackages } from './assets.mjs';

const escapeRawText = (text, tag) => text.replace(new RegExp(`</${tag}`, 'gi'), match => `<\\/${match.slice(2)}`);

const checksumOf = bytes => createHash('sha256').update(bytes).digest('hex');
const liveWeb = process.argv.includes('--web-only');
const webDestination = liveWeb ? 'web-live' : 'web';

const targets = {
  web: { entry: 'src/platform/web.ts', format: 'esm' },
  wechat: { entry: 'src/platform/wechat.ts', format: 'iife' },
};
async function prepare(name) {
  if (name === 'wechat' && process.env.WECHAT_APPID && !/^wx[a-f\d]{16}$/i.test(process.env.WECHAT_APPID)) {
    throw new Error('Expected a valid WECHAT_APPID');
  }
  if (name === 'web') for (const [path, variant] of Object.entries(webVariants)) {
    const checksum = checksumOf(await readFile(base + path));
    if (checksum !== variant.sha256) throw new Error(`Stale optimized image for ${path}. Run tools/optimize-web-images.py.`);
    const encoded = await readFile(`${base}web/optimized/${variant.file}`);
    if (!variant.file.endsWith(`-${checksumOf(encoded).slice(0, 16)}.webp`)) {
      throw new Error(`Invalid optimized image fingerprint for ${path}. Run tools/optimize-web-images.py.`);
    }
  }
  const destination = name === 'web' ? webDestination : name;
  await copyRuntimeAssets(base, destination, runtime);
  await cp(`${base}${name}`, `${base}dist/${destination}`, { recursive: true });
  if (name === 'web') {
    const preview = soldierPreviewConfig();
    // Preview keeps authored full-cell PNGs; gameplay packages only the trimmed pages.
    const paths = new Set(Object.values(preview.units).flatMap(unit => [unit.image, ...Object.values(unit.walks)]));
    await Promise.all([...paths].map(async path => {
      const target = `${base}dist/${destination}/${path}`;
      await mkdir(dirname(target), { recursive: true });
      await copyFile(`${base}${path}`, target);
    }));
    await writeFile(`${base}dist/${destination}/soldier-preview-config.json`, JSON.stringify(preview, null, 2) + '\n');
  }
  await cp(`${base}audio-credits.txt`, `${base}dist/${destination}/audio-credits.txt`);
  if (name === 'wechat') await Promise.all([...BACKGROUND_PACKAGES, STORY_PACKAGE].map(pkg =>
    cp(`${base}wechat/battle-assets/game.js`, `${base}dist/wechat/${pkg}/game.js`)));
  if (name === 'wechat' && process.env.WECHAT_APPID) {
    const config = `${base}dist/wechat/project.config.json`;
    const json = JSON.parse(await readFile(config, 'utf8'));
    json.appid = process.env.WECHAT_APPID;
    await writeFile(config, JSON.stringify(json, null, 2) + '\n');
  }
  return {
    absWorkingDir: base, entryPoints: [targets[name].entry], bundle: true,
    outfile: `dist/${destination}/game.js`, format: targets[name].format, platform: 'browser',
    target: 'es2018', legalComments: 'none', logLevel: 'info', minify: !process.argv.includes('--serve'),
  };
}

// Bundle exact runtime bytes to avoid 175 first-load requests, but keep independent
// deadlines and fallbacks instead of one all-or-nothing download. Story images are fetched only on mode entry.
async function writeWebAssetPacks(directory) {
  const byteBudget = 1.25 * 1024 * 1024;
  const ordinary = RUNTIME_RESOURCES.filter(({ mime, group }) => mime !== 'image/jpeg' && group !== 'story' && group !== 'battle-backgrounds');
  const story = RUNTIME_RESOURCES.filter(({ group }) => group === 'story');
  const entries = await Promise.all([...ordinary, ...story].map(async ({ path, mime }) => {
    const variant = webVariants[path];
    const bytes = await readFile(variant ? `${base}web/optimized/${variant.file}` : base + path);
    return { path, type: variant ? 'image/webp' : mime, bytes };
  }));
  const index = {};
  const pending = [];
  let size = 0;
  async function flush() {
    if (!pending.length) return;
    let offset = 0;
    const header = {};
    for (const { path, bytes, type } of pending) {
      header[path] = [offset, bytes.length, type];
      offset += bytes.length;
    }
    const json = Buffer.from(JSON.stringify(header));
    const prefix = Buffer.alloc(4);
    prefix.writeUInt32BE(json.length);
    const pack = Buffer.concat([prefix, json, ...pending.map(entry => entry.bytes)]);
    const file = `battle-assets-${checksumOf(pack).slice(0, 16)}.bin`;
    await writeFile(directory + file, pack);
    for (const { path } of pending) index[path] = file;
    pending.length = 0;
    size = 0;
  }
  for (const entry of entries) {
    if (size + entry.bytes.length > byteBudget) await flush();
    pending.push(entry);
    size += entry.bytes.length;
  }
  await flush();
  return index;
}

// A newly deployed index should never pair old cached code with the new asset manifest.
async function versionWebEntry() {
  const directory = `${base}dist/${webDestination}/`;
  const [html, css, js, packs] = await Promise.all([
    readFile(directory + 'index.html', 'utf8'), readFile(directory + 'style.css'), readFile(directory + 'game.js'), writeWebAssetPacks(directory),
  ]);
  const bundle = `game-${checksumOf(js).slice(0, 16)}.js`;
  await writeFile(directory + bundle, js);
  await writeFile(directory + 'index.html', html
    .replace('</head>', () => `  <script id="startup-asset-packs" type="application/json">${JSON.stringify(packs)}</script>\n</head>`)
    .replace('href="style.css"', `href="style.css?v=${checksumOf(css).slice(0, 16)}"`)
    .replace('src="game.js"', `src="${bundle}"`));
  await pruneWebBuildArtifacts(base, { bundle, packs: Object.values(packs), target: webDestination,
    variants: Object.values(webVariants).map(variant => variant.file) });
}

async function buildFilePreview() {
  const [template, css, credits, packed, bundle] = await Promise.all([
    readFile(`${base}web/index.html`, 'utf8'),
    readFile(`${base}web/style.css`, 'utf8'),
    readFile(`${base}audio-credits.txt`, 'utf8'),
    packRuntimeAssets(base, runtime),
    build({
      absWorkingDir: base, entryPoints: [targets.web.entry], bundle: true, write: false,
      format: 'iife', platform: 'browser', target: 'es2018', legalComments: 'none', minify: true,
    }),
  ]);
  const cssTag = '<link rel="stylesheet" href="style.css">';
  const jsTag = '<script type="module" src="game.js"></script>';
  if (!template.includes(cssTag) || !template.includes(jsTag)) {
    throw new Error('Offline preview template is missing the stylesheet or script tag.');
  }
  const embedded = Object.entries(packed).map(([path, data]) =>
    `<script type="application/octet-stream" data-battle-resource="${path}">${data}</script>`).join('\n');
  const html = template
    .replace('<head>', '<head>\n  <!-- Generated by npm run build. Do not edit directly. -->')
    .replace('<link rel="license" href="audio-credits.txt">', () => `<!-- ${credits.trim()} -->`)
    .replace(cssTag, () => `<style>\n${escapeRawText(css, 'style')}</style>`)
    .replace(jsTag, () => `${embedded}\n  <script>${escapeRawText(bundle.outputFiles[0].text, 'script')}</script>`);
  const offlineEntry = `${base}打开游戏.html`;
  const dedicatedLiveEntry = await readFile(offlineEntry, 'utf8').then(
    text => text.includes('XIAOBING_UNIFIED_LIVE_ENTRY'), error => {
      if (error.code !== 'ENOENT') throw error;
      return false;
    });
  if (dedicatedLiveEntry) {
    await writeFile(`${base}dist/离线核验快照.html`, html, 'utf8');
    console.log('Offline verification snapshot: dist/离线核验快照.html (live entry unchanged)');
  } else {
    await writeFile(offlineEntry, html, 'utf8');
    console.log('Offline preview: 打开游戏.html');
  }
}

await verifyRecruitAtlasSources(base);
const { runtime } = await inspectAssets();

if (process.argv.includes('--serve')) {
  const ctx = await context(await prepare('web'));
  await ctx.watch();
  const { hosts, port } = await ctx.serve({ host: '127.0.0.1', port: Number(process.env.PORT ?? 5173), servedir: `${base}dist/web` });
  console.log(`Battle preview: http://${hosts[0]}:${port}`);
} else if (liveWeb) {
  await build(await prepare('web'));
  await versionWebEntry();
} else {
  await Promise.all([
    ...Object.keys(targets).map(async name => {
      await build(await prepare(name));
      if (name === 'web') await versionWebEntry();
      if (name === 'wechat') {
        const { mainBytes, subpackageBytes, totalBytes } = await validateWechatPackages(`${base}dist/wechat`);
        const size = bytes => (bytes / (1024 * 1024)).toFixed(2) + ' MiB';
        console.log(`WeChat packages: main ${size(mainBytes)}, battle ${size(subpackageBytes)}, total ${size(totalBytes)}`);
      }
    }),
    buildFilePreview(),
  ]);
}
