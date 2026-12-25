import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { BATTLE_BACKGROUNDS, DEFAULT_BACKGROUND } from '../src/battle/background-catalog.ts';
import { BattleBackgrounds } from '../src/battle/background-rotation.ts';
import { BattleGame } from '../src/battle/game.ts';
import { LOGIN_IMAGES } from '../src/resources.ts';
import type { ScreenPhase } from '../src/battle/layout.ts';

const image = (path: string) => ({ path }) as unknown as CanvasImageSource;
const maps = new Set<string>(BATTLE_BACKGROUNDS.map(({ path }) => path));
const flush = () => new Promise(resolve => setImmediate(resolve));

function pathOf(source: CanvasImageSource | undefined) {
  return (source as unknown as { path: string } | undefined)?.path;
}

test('login and battle backgrounds ship as smaller JPEGs at their original dimensions', async () => {
  const base = new URL('../', import.meta.url);
  for (const path of [...LOGIN_IMAGES.filter(path => path.endsWith('.jpg')), ...[...maps].filter(path => path.endsWith('.jpg'))]) {
    assert.match(path, /\.jpg$/);
    const original = await readFile(new URL(path.replace(/\.jpg$/, '.png'), base));
    const jpeg = await readFile(new URL(path, base));
    assert.equal(jpeg.readUInt16BE(0), 0xffd8, path);
    assert.equal(jpeg.readUInt16BE(jpeg.length - 2), 0xffd9, path);
    let offset = 2;
    while (offset + 9 < jpeg.length && ![0xffc0, 0xffc2].includes(jpeg.readUInt16BE(offset))) {
      offset += 2 + jpeg.readUInt16BE(offset + 2);
    }
    assert.deepEqual([jpeg.readUInt16BE(offset + 7), jpeg.readUInt16BE(offset + 5)],
      [original.readUInt32BE(16), original.readUInt32BE(20)], path);
    assert.ok(jpeg.length < original.length / 3, path);
  }
});

test('map rotation loads one image per round, visits every map in a shuffled bag and avoids back-to-back repeats', async () => {
  const requests: string[] = [];
  let seed = 10;
  const background = new BattleBackgrounds(async path => { requests.push(path); return image(path); }, undefined,
    () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  for (let i = 0; i < maps.size * 3; i++) {
    const next = background.prepare();
    assert.equal(background.prepare(), next, 'preparing the same round reuses its pending load');
    assert.equal(requests.length, i + 1);
    await next;
    assert.equal(pathOf(background.take()), requests[i]);
    assert.equal(background.ready, false);
    if (i) assert.notEqual(requests[i], requests[i - 1]);
  }
  for (let i = 0; i < maps.size * 3; i += maps.size) assert.deepEqual(new Set(requests.slice(i, i + maps.size)), maps);
});

test('an unavailable map falls back before the match starts, even when all map images fail', async () => {
  const alternate = BATTLE_BACKGROUNDS[1];
  const requests: string[] = [];
  const failed = new BattleBackgrounds(async path => {
    requests.push(path);
    if (path === alternate.path) throw Error('offline');
    return image(path);
  }, [alternate]);
  await failed.prepare();
  assert.deepEqual(requests, [alternate.path, DEFAULT_BACKGROUND.path]);
  assert.equal(pathOf(failed.take()), DEFAULT_BACKGROUND.path);
  const offline = new BattleBackgrounds(async () => { throw Error('offline'); }, [alternate]);
  await offline.prepare();
  assert.equal(offline.ready, true);
  assert.equal(offline.take(), undefined, 'the painter can use its solid fallback');
});

test('the first round reuses the single map requested on startup', async () => {
  const requests: string[] = [];
  let finish!: (image: CanvasImageSource) => void;
  const next = new BattleBackgrounds(path => {
    requests.push(path);
    return new Promise(resolve => { finish = resolve; });
  }, [BATTLE_BACKGROUNDS[1]]);
  const waiting = next.prepareFirst();
  assert.equal(next.prepare(), waiting);
  assert.equal(next.ready, false);
  assert.deepEqual(requests, [BATTLE_BACKGROUNDS[1].path]);
  finish(image(requests[0]));
  await waiting;
  assert.equal(next.ready, true);
  assert.equal(pathOf(next.take()), requests[0]);
});

test('required web startup uses an actual first image or fails after at most two maps', async () => {
  const alternate = BATTLE_BACKGROUNDS[1];
  const requests: string[] = [];
  let bothFail = true;
  const rotation = new BattleBackgrounds(async path => {
    requests.push(path);
    if (bothFail || path === alternate.path) throw Error('offline');
    return image(path);
  }, [DEFAULT_BACKGROUND, alternate], () => .99);
  await assert.rejects(rotation.prepareFirst(), /首张战斗底图加载失败/);
  assert.equal(rotation.ready, false);
  assert.deepEqual(requests, [alternate.path, DEFAULT_BACKGROUND.path]);
  bothFail = false;
  await rotation.prepareFirst();
  assert.equal(rotation.ready, true);
  assert.equal(pathOf(rotation.take()), DEFAULT_BACKGROUND.path);
});

test('both game modes retain a ready first JPEG when later maps are unavailable', async () => {
  let failMaps = false;
  const game = new BattleGame({
    surface: { width: 390, height: 844 }, context: {} as CanvasRenderingContext2D, requestFrame() {},
    manualBattleStart: true, loadImage: async path => {
      if (failMaps && maps.has(path)) throw Error('offline');
      return image(path);
    },
  });
  await game.preloadFirstBackground();
  await game.load(); await game.preloadBattleArt();
  game.act('enter'); game.act('mode-challenge');
  await flush();
  const first = pathOf(game['art']?.terrain);
  assert.ok(first && maps.has(first));
  failMaps = true;
  game.act('start'); game.act('pause'); game.act('back-modes');
  game.act('mode-versus');
  await flush();
  assert.equal(game['screen'], 'versus');
  assert.equal(pathOf(game['art']?.terrain), first);
});

test('the battle keeps its chosen map until reset/start or rematch, loading before the clock restarts', async () => {
  let slow = false;
  let finishLoading: (() => void) | undefined;
  let phase: ScreenPhase = 'login';
  const requests: string[] = [];
  const game = new BattleGame({
    surface: { width: 390, height: 844 }, context: {} as CanvasRenderingContext2D, requestFrame() {}, manualBattleStart: true,
    onControls: (_, next) => { phase = next; },
    loadImage: async path => {
      if (maps.has(path)) {
        requests.push(path);
        if (slow) await new Promise<void>(resolve => { finishLoading = resolve; });
      }
      return image(path);
    },
  });
  const map = () => pathOf(game['art']?.terrain);
  await game.load();
  await game.preloadBattleArt();
  assert.deepEqual(requests, [], 'loading the shared battle art does not request a map');
  await game.preloadFirstBackground();
  assert.equal(requests.length, 1);
  game.act('enter');
  game.act('mode-versus');
  await flush();
  const firstMap = map();
  game.act('start');
  assert.equal(phase, 'running');
  game.act('pause');
  game.act('resume');
  assert.equal(map(), firstMap);
  assert.equal(requests.length, 1);

  game.act('pause');
  game.act('reset');
  assert.equal(map(), firstMap, 'returning to ready does not spend a map');
  slow = true;
  game.act('start');
  game.act('start');
  assert.equal(phase, 'ready');
  assert.equal(requests.length, 2);
  assert.equal(map(), firstMap);
  finishLoading!();
  await flush();
  const secondMap = map();
  assert.notEqual(firstMap, secondMap);
  assert.equal(phase, 'running');
  assert.equal(game['state'].elapsed, 0);

  game['state'].phase = 'won';
  game['state'].combat.result = 'won';
  game.act('retry');
  assert.equal(map(), secondMap);
  assert.equal(requests.length, 3);
  finishLoading!();
  await flush();
  assert.equal(phase, 'running');
  assert.equal(game['state'].elapsed, 0);
  assert.notEqual(map(), secondMap);
});

test('both versus and challenge can enter with a newly added lossless background', async () => {
  for (const mode of ['mode-versus', 'mode-challenge'] as const) {
    const random = Math.random;
    let game: BattleGame;
    try {
      // The shuffle retains its order, so the newest map is the first drawn.
      Math.random = () => .999;
      game = new BattleGame({
        surface: { width: 390, height: 844 }, context: {} as CanvasRenderingContext2D,
        requestFrame() {}, manualBattleStart: true, loadImage: async path => image(path),
      });
    } finally { Math.random = random; }
    await game.preloadFirstBackground();
    await game.load();
    await game.preloadBattleArt();
    game.act('enter');
    game.act(mode);
    await flush();
    assert.equal(pathOf(game['art']?.terrain), 'assets/battle/backgrounds/winter.webp');
    assert.equal(game['screen'], mode === 'mode-versus' ? 'versus' : 'challenge');
  }
});
