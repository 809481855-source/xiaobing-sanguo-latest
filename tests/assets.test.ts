import { DEMON_LUBU_ART } from '../src/story/demon-lubu-assets.ts';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import test from 'node:test';
import { loadBattleArt } from '../src/battle/art.ts';
import { BATTLE_BACKGROUNDS } from '../src/battle/background-catalog.ts';
import { BRAWLER_ART, BRAWLER_MINIONS, BRAWLER_MINION_WALKS, DEMON_MINIONS, DEMON_MINION_WALKS, PORTAL_ART, STORY_TERRAIN, STORY_ZOMBIES, STORY_ZOMBIE_WALKS } from '../src/story/assets.ts';
import { wechatAssetPackage, wechatAssetPath, WECHAT_ASSET_PACKAGES } from '../src/platform/wechat-package.ts';
import { LOGIN_IMAGES, RUNTIME_RESOURCES, audioBank, audioPath } from '../src/resources.ts';
import nativeVariants from '../src/platform/wechat-image-variants.json' with { type: 'json' };
import { copyRuntimeAssets, inspectAssets, packRuntimeAssets, projectRoot, pruneWebBuildArtifacts, validateWechatPackages } from '../tools/assets.mjs';

const SCIENTIST_MINION_IMAGES = [
  'assets/story/zombie-researcher-attacks.png',
  'assets/story/zombie-technician-attacks.png',
  'assets/story/zombie-researcher-walk.png',
  'assets/story/zombie-technician-walk.png',
] as const;

test('battle images, login images and all audio are shipped with matching MIME types', async () => {
  const loaded: string[] = [];
  await loadBattleArt(async path => {
    loaded.push(path);
    return {} as CanvasImageSource;
  });
  const expected = new Map<string, string>([
    ...loaded.map(path => [path, path.endsWith('.webp') ? 'image/webp' : 'image/png'] as const),
    ...[...Object.values(PORTAL_ART), ...Object.values(BRAWLER_ART)].map(path => [path, path.endsWith('.webp') ? 'image/webp' : 'image/png'] as const),
    ...SCIENTIST_MINION_IMAGES.map(path => [path, 'image/png'] as const),
    ...[...Object.values(BRAWLER_MINIONS), ...Object.values(BRAWLER_MINION_WALKS)].map(path => [path, 'image/png'] as const),
    ...[...Object.values(DEMON_MINIONS), ...Object.values(DEMON_MINION_WALKS)].map(path => [path, 'image/png'] as const),
    ...Object.values(DEMON_LUBU_ART).map(path => [path, 'image/webp'] as const),
    ...Object.values(STORY_TERRAIN).map(path => [path, 'image/jpeg'] as const),
    ...BATTLE_BACKGROUNDS.map(({ path }) => [path, path.endsWith('.webp') ? 'image/webp' : 'image/jpeg'] as const),
    ...LOGIN_IMAGES.map(path => [path, path.endsWith('.webp') ? 'image/webp' : path.endsWith('.png') ? 'image/png' : 'image/jpeg'] as const),
    ...(Object.keys(audioBank) as (keyof typeof audioBank)[]).map(key => [audioPath(key), 'audio/wav'] as const),
  ]);
  assert.deepEqual([...Object.values(STORY_ZOMBIES), ...Object.values(STORY_ZOMBIE_WALKS)], SCIENTIST_MINION_IMAGES);
  for (const path of SCIENTIST_MINION_IMAGES) {
    const entries = RUNTIME_RESOURCES.filter(entry => entry.path === path);
    assert.equal(entries.length, 1, `${path} must be registered exactly once`);
    assert.equal(entries[0].mime, 'image/png');
    assert.equal(entries[0].group, 'story');
    assert.equal(wechatAssetPackage(path), 'story-assets');
  }
  const { runtime } = await inspectAssets();
  assert.deepEqual(new Map(runtime.map(({ path, mime }) => [path, mime])), expected);
  assert.ok(!expected.has('assets/battle/cart-ally.png'));
  assert.ok(!expected.has('assets/login/login-1.png'));
  assert.ok(!expected.has('assets/battle/sprites.json'));
  assert.ok(!expected.has('assets/audio/manifest.json'));
});

test('resource validation rejects missing, duplicate and unsafe paths', async () => {
  const entry = RUNTIME_RESOURCES[0];
  await assert.rejects(inspectAssets(projectRoot, [entry, entry]), /Duplicate runtime asset/);
  await assert.rejects(inspectAssets(projectRoot, [{ ...entry, path: 'assets/battle/missing-runtime-test.png' }]), /Missing or empty runtime asset/);
  await assert.rejects(inspectAssets(projectRoot, [{ ...entry, path: 'assets/../outside.png' }]), /Invalid runtime asset path/);
});

test('asset copying prunes only generated assets; offline encoding matches source bytes', async t => {
  const temp = await realpath(tmpdir());
  const root = await mkdtemp(join(temp, 'xiaobing-assets-'));
  t.after(async () => {
    assert.equal(dirname(await realpath(root)), temp);
    await rm(root, { recursive: true });
  });
  const entry = RUNTIME_RESOURCES[0];
  const source = join(root, entry.path);
  const dest = join(root, 'dist/web');
  const target = join(dest, entry.path);
  const bytes = Buffer.from([12, 34, 56]);
  await mkdir(dirname(source), { recursive: true });
  await mkdir(dirname(target), { recursive: true });
  await writeFile(source, bytes);
  await writeFile(join(dirname(source), 'source-only.png'), bytes);
  await writeFile(join(dirname(target), 'stale.png'), bytes);
  await writeFile(join(dest, 'game.js'), 'keep');
  await copyRuntimeAssets(root, 'web', [entry]);
  assert.deepEqual(await readdir(dirname(target)), [basename(entry.path)]);
  assert.deepEqual(await readFile(target), bytes);
  assert.equal(await readFile(join(dest, 'game.js'), 'utf8'), 'keep');
  assert.deepEqual(await readFile(join(dirname(source), 'source-only.png')), bytes);
  assert.deepEqual(await packRuntimeAssets(root, [entry]), { [entry.path]: `data:${entry.mime};base64,${bytes.toString('base64')}` });
});

test('Web build cleanup removes only superseded packs, bundles and WebP variants', async t => {
  const temp = await realpath(tmpdir());
  const root = await mkdtemp(join(temp, 'xiaobing-web-prune-'));
  t.after(async () => {
    assert.equal(dirname(await realpath(root)), temp);
    await rm(root, { recursive: true });
  });
  const stale = '0000000000000000', live = 'a5a5a5a5a5a5a5a5';
  const obsolete = [`game-${stale}.js`, `core-images-${stale}.bin`, `battle-assets-${stale}.bin`,
    `optimized/skill-${stale}.webp`, 'optimized/login-battlefield.webp', 'optimized/terrain.webp'];
  const bundle = `game-${live}.js`, pack = `battle-assets-${live}.bin`, variant = `skill-${live}.webp`;
  const preserved = [bundle, pack, `optimized/${variant}`, 'game.js', 'index.html', 'optimized/manifest.json',
    'optimized/notes.webp', 'assets/reference.png'];
  const dest = join(root, 'dist/web');
  for (const file of [...obsolete, ...preserved]) {
    await mkdir(dirname(join(dest, file)), { recursive: true });
    await writeFile(join(dest, file), file);
  }
  await pruneWebBuildArtifacts(root, { bundle, packs: [pack], variants: [variant] });
  for (const file of obsolete) await assert.rejects(readFile(join(dest, file)), { code: 'ENOENT' });
  for (const file of preserved) assert.equal(await readFile(join(dest, file), 'utf8'), file);
});

test('the WeChat build places battle files in its declared subpackage, not the main package', async t => {
  const temp = await realpath(tmpdir());
  const root = await mkdtemp(join(temp, 'xiaobing-wechat-'));
  t.after(async () => {
    assert.equal(dirname(await realpath(root)), temp);
    await rm(root, { recursive: true });
  });
  const backgroundPaths = new Set<string>(BATTLE_BACKGROUNDS.map(({ path }) => path));
  const entries = RUNTIME_RESOURCES.filter(({ path }) =>
    backgroundPaths.has(path) || path === 'assets/battle/items/coin.png' || path === LOGIN_IMAGES[0] || path === audioPath('camp') || path === PORTAL_ART.machine);
  assert.equal(entries.length, BATTLE_BACKGROUNDS.length + 4);
  const expectedBytes = new Map<string, Buffer>();
  for (const { path } of entries) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    const variant = (nativeVariants as Record<string, { file: string }>)[path];
    if (variant) {
      const original = await readFile(join(projectRoot, path));
      const encoded = await readFile(join(projectRoot, 'web/optimized', variant.file));
      await mkdir(join(root, 'web/optimized'), { recursive: true });
      await writeFile(join(root, 'web/optimized', variant.file), encoded);
      await writeFile(join(root, path), original);
      expectedBytes.set(path, encoded);
    } else {
      await writeFile(join(root, path), path);
      expectedBytes.set(path, Buffer.from(path));
    }
  }
  const dest = join(root, 'dist/wechat');
  await mkdir(join(dest, 'assets/battle'), { recursive: true });
  await writeFile(join(dest, 'assets/battle/stale.png'), 'stale file from the old main package');
  await copyRuntimeAssets(root, 'wechat', entries);
  for (const { path } of entries) assert.deepEqual(await readFile(join(dest, wechatAssetPath(path))), expectedBytes.get(path));
  assert.deepEqual(await readdir(join(dest, 'assets')), ['audio']);
  await writeFile(join(dest, 'game.json'), JSON.stringify({ subpackages: WECHAT_ASSET_PACKAGES.map(name => ({ name, root: name + '/' })) }));
  const sizes = await validateWechatPackages(dest);
  assert.equal(sizes.subpackageBytes, entries.filter(({ path }) => wechatAssetPackage(path))
    .reduce((total, { path }) => total + expectedBytes.get(path)!.length, 0));
  assert.equal(sizes.totalBytes, sizes.mainBytes + sizes.subpackageBytes);
  await writeFile(join(dest, 'too-large.js'), Buffer.alloc(4 * 1024 * 1024 + 1));
  await assert.rejects(validateWechatPackages(dest), /main.*4 MiB max/);
});
