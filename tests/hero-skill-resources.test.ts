import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import test from 'node:test';
import { loadBattleBaseArt } from '../src/battle/art.ts';
import { HERO_ULTIMATE_IMAGES } from '../src/battle/resources/hero-ultimates.ts';
import { HERO_SKILL_IMAGES, HERO_SKILL_SOURCES } from '../src/battle/resources/normal-skills.ts';
import { atlasImageSource, runtimeAtlas } from '../src/battle/trimmed-atlas.ts';
import { BATTLE_PACKAGE, wechatAssetPackage, wechatAssetPath } from '../src/platform/wechat-package.ts';
import * as resources from '../src/resources.ts';
import webVariants from '../web/optimized/manifest.json' with { type: 'json' };

const pathsFor = (entries: readonly (readonly [string, string])[]) => [...new Set(entries.map(([, path]) => path))];

test('ordinary and ultimate descriptors keep the public exports, ordered group, and native/web assets', async () => {
  assert.equal(resources.HERO_SKILL_SOURCES, HERO_SKILL_SOURCES);
  assert.equal(resources.HERO_SKILL_IMAGES, HERO_SKILL_IMAGES);
  assert.equal(resources.HERO_ULTIMATE_IMAGES, HERO_ULTIMATE_IMAGES);
  assert.deepEqual(HERO_SKILL_IMAGES, HERO_SKILL_SOURCES.map(([key, path]) => [key, runtimeAtlas(path)]));
  assert.deepEqual(HERO_ULTIMATE_IMAGES.slice(0, 2), [
    ['guanBody', 'assets/battle/vfx/ultimate-guan-body-spin.webp'],
    ['guanSpin', 'assets/battle/vfx/ultimate-guan-approved-spin.webp'],
  ]);
  assert(HERO_ULTIMATE_IMAGES.some(([key, path]) => key === 'guanOuter' && path === 'assets/battle/vfx/ultimate-guan-outer.webp'));
  const normalKeys = new Set<string>(HERO_SKILL_SOURCES.map(([key]) => key));
  assert(HERO_ULTIMATE_IMAGES.every(([key]) => !normalKeys.has(key)));

  const sourcePaths = [...pathsFor(HERO_SKILL_IMAGES), ...pathsFor(HERO_ULTIMATE_IMAGES)];
  assert.equal(new Set(sourcePaths).size, sourcePaths.length);
  assert.deepEqual(resources.RUNTIME_RESOURCES.filter(resource => resource.group === 'hero-skills'),
    sourcePaths.map(path => ({ path, mime: path.endsWith('.webp') ? 'image/webp' : 'image/png', group: 'hero-skills' })));
  assert.equal(new Set(sourcePaths.map(wechatAssetPath)).size, sourcePaths.length);
  for (const path of sourcePaths) {
    assert.equal(wechatAssetPackage(path), BATTLE_PACKAGE);
    await access(new URL(`../${path}`, import.meta.url));
    const variant = (webVariants as Record<string, { file: string }>)[path];
    if (variant) await access(new URL(`../web/optimized/${variant.file}`, import.meta.url));
  }
});

test('battle loader exposes ordinary clips and ultimate images separately, loading each physical page once', async () => {
  const calls = new Map<string, number>(), pages = new Map<string, CanvasImageSource>();
  const art = await loadBattleBaseArt(async path => {
    calls.set(path, (calls.get(path) ?? 0) + 1);
    const image = { path } as unknown as CanvasImageSource;
    pages.set(path, image);
    return image;
  });
  assert.deepEqual(Object.keys(art.heroSkills ?? {}), HERO_SKILL_SOURCES.map(([key]) => key));
  assert.deepEqual(Object.keys(art.heroUltimates ?? {}), HERO_ULTIMATE_IMAGES.map(([key]) => key));
  for (const [key, path] of HERO_SKILL_IMAGES) assert.equal(atlasImageSource(art.heroSkills![key]!), pages.get(path));
  for (const [key, path] of HERO_ULTIMATE_IMAGES) assert.equal(art.heroUltimates?.[key], pages.get(path));
  for (const path of [...pathsFor(HERO_SKILL_IMAGES), ...pathsFor(HERO_ULTIMATE_IMAGES)]) assert.equal(calls.get(path), 1, path);
});
