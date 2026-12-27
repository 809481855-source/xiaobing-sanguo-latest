import { atlasImageSource } from '../src/battle/trimmed-atlas.ts';
﻿import { BATTLE_BACKGROUNDS } from '../src/battle/background-catalog.ts';
import assert from 'node:assert/strict';
import test from 'node:test';
import { loadBattleBaseArt, streamAttackArt } from '../src/battle/art.ts';
import { webResources } from '../src/platform/web-images.ts';
import { BATTLE_IMAGES, LOGIN_IMAGES, HERO_ATTACK_IMAGES, TROOP_ATTACK_IMAGES } from '../src/resources.ts';
import { BattleGame } from '../src/battle/game.ts';
import { FramePacer } from '../src/battle/frame-pacer.ts';
import { detailForImpacts } from '../src/battle/impact-detail.ts';
import type { Impact, ShellMiss } from '../src/battle/combat/model.ts';
import { createImageLoader } from '../src/battle/image-loader.ts';

const flush = () => new Promise<void>(resolve => setImmediate(resolve));

test('the shared image queue limits concurrent loads, deduplicates paths and retries failures', async () => {
  const work: { path: string; resolve: () => void; reject: () => void }[] = [];
  const image = {} as CanvasImageSource;
  const load = createImageLoader(path => new Promise((resolve, reject) => {
    work.push({ path, resolve: () => resolve(image), reject: () => reject(new Error('missing')) });
  }), 2);
  const a = load('a'), b = load('b'), c = load('c');
  assert.equal(load('a'), a);
  await flush();
  assert.deepEqual(work.map(item => item.path), ['a', 'b']);
  const rejected = assert.rejects(b, /missing/);
  work[1].reject();
  await rejected;
  await flush();
  assert.deepEqual(work.map(item => item.path), ['a', 'b', 'c']);
  const retry = load('b');
  work[0].resolve();
  await flush();
  assert.deepEqual(work.map(item => item.path), ['a', 'b', 'c', 'b']);
  work[2].resolve();
  work[3].resolve();
  assert.deepEqual(await Promise.all([a, c, retry]), [image, image, image]);
  assert.equal(load('b'), retry);
});

test('the canvas renders fewer frames only when idle or under sustained load and recovers without oscillation', () => {
  const frames = new FramePacer();
  assert.equal(frames.due(0, false), true);
  frames.painted(0, 2, false);
  assert.equal(frames.due(8, false), false);
  assert.equal(frames.due(16.7, false), true);
  assert.equal(frames.due(16.7, true), false);
  for (let i = 1; i <= 4; i++) frames.painted(i * 17, 15, false);
  assert.equal(frames.due(68 + 17, false), false);
  assert.equal(frames.due(68 + 34, false), true);
  for (let i = 1; i <= 90; i++) frames.painted(68 + i * 34, 3, false);
  assert.equal(frames.due(68 + 90 * 34 + 17, false), true);
});

test('stacked skill effects keep a bounded full-detail budget without discarding hit events', () => {
  const hit = (index: number, more: Partial<Impact> = {}): Impact => ({
    x: 360, y: 800, kind: 'wave', target: 'soldier', targetId: `unit-${index}`,
    team: 'ally', damage: 3, at: index / 100, style: 'jade', ...more,
  });
  const stack = [hit(0), ...Array.from({ length: 14 }, (_, i) => hit(i + 1, { targetId: `unit-${i % 8}` }))];
  const cart = hit(0, { kind: 'shell', target: 'cart', targetId: 'enemy-cart' });
  const shells = [cart, ...Array.from({ length: 9 }, (_, i) => hit(i + 1, { kind: 'shell' }))];
  const expired = hit(-100, { kind: 'shell', target: 'cart' });
  const miss: ShellMiss = { x: 320, y: 800, groundY: 816, direction: { dirX: 0, dirY: 1 }, kind: 'shell', team: 'ally', at: .16 };
  const impacts = Object.freeze([...stack, ...shells, expired].map(event => Object.freeze(event)));
  const detail = detailForImpacts(impacts, [miss], .2);
  assert.equal(detail.skill.size, 5);
  assert.equal(new Set([...detail.skill].map(item => item.targetId)).size, 5);
  assert.ok(detail.skill.has(stack.at(-1)!));
  assert.deepEqual([...detail.shell], [cart, shells.at(-1)!, shells.at(-2)!]);
  assert.equal(detail.shell.has(miss), false);
  assert.equal(impacts.length, 26);
});

test('a skipped Canvas paint does not skip or batch the fixed battle ticks', async () => {
  const callbacks: ((time: number) => void)[] = [];
  let paints = 0;
  const ctx = new Proxy({ setTransform() { paints++; }, createLinearGradient: () => ({ addColorStop() {} }) },
    { get: (target, key) => key in target ? Reflect.get(target, key) : () => {} }) as unknown as CanvasRenderingContext2D;
  const game = new BattleGame({ context: ctx, surface: { width: 0, height: 0 },
    manualBattleStart: true, requestFrame: fn => callbacks.push(fn), loadImage: async () => ({} as CanvasImageSource) });
  game.resize({ width: 390, height: 844, dpr: 1 });
  await game.load(); await game.preloadBattle();
  game.act('enter'); game.act('mode-versus'); game.act('start');
  for (let i = 0; i < 4; i++) game['pacer'].painted(900 + i * 17, 15, false);
  callbacks.shift()!(1000);
  const startingPaints = paints;
  callbacks.shift()!(1017);
  assert.equal(paints, startingPaints);
  assert.equal(game['state'].elapsed, 1 / 60);
  callbacks.shift()!(1034);
  assert.equal(paints, startingPaints + 1);
  assert.equal(game['state'].elapsed, 2 / 60);
});


test('online mode selection waits for current hero atlases but not retired troop atlases', async () => {
  const image = {} as CanvasImageSource;
  const requests: string[] = [];
  const callbacks: ((time: number) => void)[] = [];
  let phase: string | undefined;
  const outlets = new Set(TROOP_ATTACK_IMAGES.map(([, path]) => path));
  const context = new Proxy({ createLinearGradient: () => ({ addColorStop() {} }) },
    { get: (target, key) => key in target ? Reflect.get(target, key) : () => {} }) as unknown as CanvasRenderingContext2D;
  const game = new BattleGame({
    context, surface: { width: 0, height: 0 }, progressiveArt: true,
    manualBattleStart: true, requestFrame: fn => callbacks.push(fn), onControls: (_, next) => { phase = next; },
    loadImage: path => {
      requests.push(path);
      if (path === LOGIN_IMAGES[0]) return Promise.reject(new Error('optional login image unavailable'));
      if (outlets.has(path)) return Promise.reject(new Error('optional atlas unavailable'));
      return Promise.resolve(image);
    },
  });
  game.resize({ width: 390, height: 844, dpr: 2 });
  await game.load();
  assert.equal(phase, 'login');
  game.act('enter');
  assert.equal(phase, 'menu');
  game.act('mode-challenge');
  await game.preloadBattle();
  assert.equal(phase, 'ready');
  assert.equal(requests.filter(path => BATTLE_BACKGROUNDS.some(map => map.path === path)).length, 1);
  assert.ok(!requests.some(path => outlets.has(path)));
  for (const [, path] of HERO_ATTACK_IMAGES) assert.ok(requests.includes(path), path);
  assert.ok(!requests.includes(LOGIN_IMAGES[0]));
  game.act('start');
  for (let frame = 0; frame < 220; frame++) callbacks.shift()?.(frame * 17);
  await flush();
  assert.equal(phase, 'running');
  const retiredTroopPages = new Set(TROOP_ATTACK_IMAGES.map(([, path]) => path));
  assert.ok(!requests.some(path => retiredTroopPages.has(path)), 'new recruits never fetch retired troop attacks');
});

test('streamed atlases arrive independently and are requested only once per unit kind', async () => {
  const image = {} as CanvasImageSource;
  const art = await loadBattleBaseArt(async () => image);
  assert.equal(art.heroAttacks, undefined);
  assert.equal(art.troopAttacks, undefined);
  assert.equal(atlasImageSource(art.heroSkills?.jade!), image);
  assert.equal(atlasImageSource(art.heroSkills?.particles!), image);
  const requests: string[] = [];
  const stream = streamAttackArt(art, async path => { requests.push(path); return image; });
  const units = [
    { hero: 'hero-guan-yu', team: 'ally', troop: 'lancer' },
    { team: 'enemy', troop: 'archer' },
  ] as const;
  stream(units);
  stream(units);
  await flush();
  assert.equal(requests.length, 1, 'only the hero attack atlas is requested');
  assert.ok(requests.every(path => !path.includes('/vfx/')));
  assert.equal(atlasImageSource(art.heroSkills?.jade!), image);
  assert.equal(atlasImageSource(art.heroAttacks?.['hero-guan-yu']?.image!), image);
  assert.equal(art.troopAttacks?.['enemy-archer'], undefined, 'retired troop atlas is not requested');
  assert.ok(art.newRecruits?.troop4, 'new archer artwork is already available');
});


test('online image loading never waits for hidden WebView decode and falls back to PNG', async t => {
  const urls: string[] = [];
  const old = Object.getOwnPropertyDescriptor(globalThis, 'Image');
  t.after(() => {
    if (old) Object.defineProperty(globalThis, 'Image', old);
    else Reflect.deleteProperty(globalThis, 'Image');
  });
  class ImageMock {
    onload?: () => void;
    onerror?: () => void;
    decode() { return new Promise<void>(() => {}); }
    set src(path: string) {
      urls.push(path);
      queueMicrotask(() => path.endsWith('.webp') ? this.onerror?.() : this.onload?.());
    }
  }
  Object.defineProperty(globalThis, 'Image', { value: ImageMock, configurable: true });
  const assets = webResources({ querySelector: () => null, querySelectorAll: () => [] } as unknown as Document);
  await assets.loadImage(LOGIN_IMAGES[1]);
  assert.deepEqual(urls, [LOGIN_IMAGES[1]], 'request the standalone login background directly');
  const coin = BATTLE_IMAGES.find(([key]) => key === 'coin')![1];
  await assets.loadImage(coin);
  assert.match(urls[1], /^optimized\/coin-[a-f0-9]{16}\.webp$/);
  assert.equal(urls[2], coin);
});
