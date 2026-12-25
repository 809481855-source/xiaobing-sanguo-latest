import { copyFile, lstat, mkdir, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import nativeVariants from '../src/platform/wechat-image-variants.json' with { type: 'json' };
import { RUNTIME_RESOURCES } from '../src/resources.ts';
import { repackRgbaPng } from './repack-png-idat.mjs';
import { WECHAT_ASSET_PACKAGES, wechatAssetPath } from '../src/platform/wechat-package.ts';

// Lossless repacking of these inspected atlases changes only their generated WeChat copies.
const wechatLosslessPngs = new Set([
  'assets/battle/atlases/troop-attacks-ally-01.png',
  'assets/battle/atlases/troop-attacks-enemy-01.png',
  'assets/battle/atlases/elite-attacks-01.png',
  'assets/battle/atlases/hero-attacks-03.png',
]);

export const projectRoot = fileURLToPath(new URL('../', import.meta.url));
const metadata = new Set(['assets/battle/sprites.json', 'assets/battle/hero-directions/guan-yu/manifest.json', 'assets/audio/manifest.json', 'assets/battle/hero-attacks/manifest.json', 'assets/battle/troop-attacks/manifest.json', 'assets/battle/trimmed-atlases.json', 'assets/battle/recruit-atlases.json', 'assets/battle/hero-metrics.json', 'assets/battle/hud/manifest.json', 'assets/battle/hud/battle-start.json', 'assets/battle/vfx/cao-cao-vfx.json', 'assets/battle/vfx/liu-bei-cross.json', 'assets/battle/vfx/hero-burst-hit-masks.json', 'assets/battle/vfx/hero-skill-sequences.json', 'assets/battle/vfx/hero-skill-enhanced.json', 'assets/battle/vfx/hero-skill-flight-loops.json']);

export async function inspectAssets(root = projectRoot, index = RUNTIME_RESOURCES) {
  const runtime = new Map();
  for (const entry of index) {
    const { path } = entry;
    if (!/^assets\/(?:[a-z0-9-]+\/)*[a-z0-9-]+\.[a-z0-9]+$/.test(path)) throw new Error(`Invalid runtime asset path: ${path}`);
    if (runtime.has(path)) throw new Error(`Duplicate runtime asset path: ${path}`);
    runtime.set(path, entry);
  }

  const files = [];
  async function visit(directory) {
    for (const item of await readdir(join(root, directory), { withFileTypes: true })) {
      const path = `${directory}/${item.name}`;
      if (item.isDirectory()) await visit(path);
      else if (item.isFile()) {
        const { size: bytes } = await lstat(join(root, path));
        const [folder, subfolder] = path.split('/').slice(1);
        files.push({
          path, bytes,
          usage: runtime.has(path) ? 'runtime' : metadata.has(path) ? 'metadata' : 'source',
          group: runtime.get(path)?.group === 'battle-backgrounds' ? 'battle-backgrounds'
            : folder === 'battle' && (subfolder === 'troop-motion' || subfolder === 'hero-attacks' || subfolder === 'troop-attacks') ? subfolder : folder,
        });
      }
    }
  }
  await visit('assets');
  const shipped = new Map(files.filter(({ usage }) => usage === 'runtime').map(file => [file.path, file]));
  for (const path of runtime.keys()) {
    if (!shipped.get(path)?.bytes) throw new Error(`Missing or empty runtime asset: ${path}`);
  }
  return { files: files.sort((a, b) => a.path.localeCompare(b.path, 'en')), runtime: [...runtime.values()] };
}

export async function copyRuntimeAssets(root, target, index = RUNTIME_RESOURCES) {
  if (target !== 'web' && target !== 'web-live' && target !== 'wechat') throw new Error(`Unknown asset build target: ${target}`);
  const { runtime } = await inspectAssets(root, index);
  const dest = join(await realpath(root), 'dist', target);
  await mkdir(dest, { recursive: true });
  // Only replace known generated areas. Never follow a symlink or junction outside the build.
  if ((await realpath(dest)) !== dest) throw new Error(`Unexpected output path: ${dest}`);
  const areas = target === 'wechat' ? ['assets', ...WECHAT_ASSET_PACKAGES] : ['assets'];
  for (const area of areas) {
    const assets = join(dest, area);
    const existing = await lstat(assets).catch(error => {
      if (error.code !== 'ENOENT') throw error;
    });
    if (!existing) continue;
    if (!existing.isDirectory() || existing.isSymbolicLink() || (await realpath(assets)) !== assets) {
      throw new Error(`Unexpected output asset directory: ${assets}`);
    }
    await rm(assets, { recursive: true });
  }
  const output = path => join(dest, target === 'wechat' ? wechatAssetPath(path) : path);
  const directories = new Set(runtime.map(({ path }) => dirname(output(path))));
  await Promise.all([...directories].map(dir => mkdir(dir, { recursive: true })));
  await Promise.all(runtime.map(async ({ path }) => {
    const source = join(root, path), destination = output(path);
    const variant = target === 'wechat' ? nativeVariants[path] : undefined;
    if (variant) {
      const original = await readFile(source);
      if (createHash('sha256').update(original).digest('hex') !== variant.sha256)
        throw new Error(`Stale WeChat lossless variant for ${path}`);
      const bytes = await readFile(join(root, 'web', 'optimized', variant.file));
      if (!variant.file.endsWith(`-${createHash('sha256').update(bytes).digest('hex').slice(0, 16)}.webp`))
        throw new Error(`Invalid WeChat lossless variant for ${path}`);
      return writeFile(destination, bytes);
    }
    if (target !== 'wechat' || !wechatLosslessPngs.has(path)) return copyFile(source, destination);
    const bytes = await readFile(source);
    return writeFile(destination, repackRgbaPng(bytes));
  }));
}

/** Remove only obsolete fingerprinted build files, not hand-authored files or public releases. */
export async function pruneWebBuildArtifacts(root, { bundle, packs, variants, target = 'web' }) {
  if (target !== 'web' && target !== 'web-live') throw new Error(`Unknown Web build target: ${target}`);
  const dist = join(await realpath(root), 'dist', target);
  const scopes = [
    [dist, /^(?:game-[a-f0-9]{16}\.js|(?:battle-assets|core-images)-[a-f0-9]{16}\.bin)$/, new Set([bundle, ...packs])],
    [join(dist, 'optimized'), /^(?:[a-z0-9-]+-[a-f0-9]{16}|login-battlefield|terrain)\.webp$/, new Set(variants)],
  ];
  // Resolve both scopes before deleting anything. Never traverse a junction or symlink.
  for (const [directory] of scopes) {
    const info = await lstat(directory);
    if (!info.isDirectory() || info.isSymbolicLink() || await realpath(directory) !== directory) {
      throw new Error(`Unexpected generated Web directory: ${directory}`);
    }
  }
  for (const [directory, pattern, keep] of scopes) {
    for (const item of await readdir(directory, { withFileTypes: true })) {
      if (item.isFile() && pattern.test(item.name) && !keep.has(item.name)) await rm(join(directory, item.name));
    }
  }
}

export async function validateWechatPackages(dest) {
  const sizeOf = async path => {
    const info = await lstat(path);
    if (info.isSymbolicLink()) throw new Error(`Unexpected link in WeChat package: ${path}`);
    if (info.isFile()) return info.size;
    const sizes = await Promise.all((await readdir(path)).map(name => sizeOf(join(path, name))));
    return sizes.reduce((sum, size) => sum + size, 0);
  };
  const config = JSON.parse(await readFile(join(dest, 'game.json'), 'utf8'));
  for (const name of WECHAT_ASSET_PACKAGES) {
    if (!config.subpackages?.some(pkg => pkg.name === name && pkg.root === name + '/')) {
      throw new Error(`WeChat game.json must declare the ${name} subpackage`);
    }
  }
  const sizes = await Promise.all(WECHAT_ASSET_PACKAGES.map(name => sizeOf(join(dest, name))));
  const subpackageBytes = sizes.reduce((sum, size) => sum + size, 0);
  const totalBytes = await sizeOf(dest);
  const mainBytes = totalBytes - subpackageBytes;
  const MiB = 1024 * 1024;
  if (mainBytes > 4 * MiB || totalBytes > 30 * MiB) {
    throw new Error(`WeChat package exceeds size limits: main ${mainBytes} bytes (4 MiB max), total ${totalBytes} bytes (30 MiB max)`);
  }
  return { mainBytes, subpackageBytes, totalBytes };
}

export async function packRuntimeAssets(root, runtime) {
  return Object.fromEntries(await Promise.all(runtime.map(async ({ path, mime }) => {
    const bytes = await readFile(join(root, path));
    return [path, `data:${mime};base64,${bytes.toString('base64')}`];
  })));
}
