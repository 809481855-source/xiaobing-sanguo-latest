import assert from 'node:assert/strict';
import test from 'node:test';
import { RUNTIME_RESOURCES } from '../src/resources.ts';
import { preloadRuntime, startupProgressLayout, startupStageLayout } from '../src/platform/startup-preload.ts';
import { createImageLoader } from '../src/battle/image-loader.ts';

const startupAssets = RUNTIME_RESOURCES.filter(asset => asset.group !== 'battle-backgrounds' && asset.group !== 'story');

test('startup waits for shared images and audio without downloading battle maps', async () => {
  const loaded: string[] = [];
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const last = startupAssets.at(-1)!.path;
  let completed = false;
  const progress: number[] = [];
  const run = preloadRuntime(async path => { loaded.push(path); return {} as CanvasImageSource; }, async path => {
    loaded.push(path); if (path === last) await gate;
  }, (done, total) => { assert.equal(total, startupAssets.length); progress.push(done); }).then(() => { completed = true; });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(completed, false);
  assert.ok(progress.at(-1)! < startupAssets.length);
  release(); await run;
  assert.equal(progress.at(-1), startupAssets.length);
  assert.deepEqual(new Set(loaded), new Set(startupAssets.map(item => item.path)));
});

test('the startup progress waits for the optional first-map preparation before reaching 100%', async () => {
  let mapCalls = 0;
  let loaded = 0;
  let release!: () => void;
  const gatedMap = new Promise<void>(resolve => { release = resolve; });
  const startup = preloadRuntime(async () => ({} as CanvasImageSource), async () => {}, (done, total) => {
    assert.equal(total, startupAssets.length + 1);
    loaded = done;
  }, { prepareFirstMap: () => { mapCalls++; return gatedMap; } });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(mapCalls, 1);
  assert.equal(loaded, startupAssets.length);
  release();
  await startup;
  assert.equal(loaded, startupAssets.length + 1);
});

test('web prioritizes login and one map but still requires every image and sound', async () => {
  const requests: string[] = [];
  const progress: [number, string | undefined][] = [];
  const login = startupAssets.filter(asset => asset.group === 'login').map(asset => asset.path);
  await preloadRuntime(async path => { requests.push(path); return {} as CanvasImageSource; },
    async path => { requests.push(path); }, (done, _, stage) => { progress.push([done, stage]); },
    { prioritizeEntry: true, prepareFirstMap: async () => { requests.push('first map'); } });
  assert.deepEqual(requests.slice(0, login.length + 1), [...login, 'first map']);
  assert.deepEqual(new Set(requests), new Set([...startupAssets.map(asset => asset.path), 'first map']));
  assert.deepEqual(progress[0], [0, 'login']);
  assert.deepEqual(progress.at(-1), [startupAssets.length + 1, undefined]);
});

test('missing login art never reaches 100% even when battle assets are healthy', async () => {
  let done = 0;
  await assert.rejects(preloadRuntime(async path => {
    if (path.startsWith('assets/login/')) throw Error('login jpg unavailable');
    return {} as CanvasImageSource;
  }, async () => {}, n => { done = n; }, { prioritizeEntry: true, prepareFirstMap: async () => {} }), /login jpg unavailable/);
  assert.ok(done < startupAssets.length + 1);
});

test('startup fails without reaching 100%, stops scheduling and can retry cached successes', async () => {
  const target = startupAssets.find(item => item.mime === 'image/png')!.path;
  let fail = true, calls = 0, done = 0;
  const load = createImageLoader(async path => {
    calls++;
    if (path === target && fail) throw new Error('offline');
    return {} as CanvasImageSource;
  });
  await assert.rejects(preloadRuntime(load, async () => {}, n => { done = n; }), /资源加载失败/);
  assert.ok(done < startupAssets.length);
  assert.ok(calls < startupAssets.length);
  fail = false;
  await preloadRuntime(load, async () => {}, n => { done = n; });
  assert.equal(done, startupAssets.length);
});


test('startup progress follows a centered 720 by 1600 design in narrow and wide viewports', () => {
  assert.deepEqual(startupProgressLayout(720, 1600), { x: 72, y: 1440, w: 576, h: 16, labelX: 360, labelY: 1412, font: 28 });
  assert.deepEqual(startupProgressLayout(360, 800), { x: 36, y: 720, w: 288, h: 8, labelX: 180, labelY: 706, font: 14 });
  assert.deepEqual(startupProgressLayout(800, 1600), { x: 112, y: 1440, w: 576, h: 16, labelX: 400, labelY: 1412, font: 28 });
});


test('white loading area stays in the centered phone-shaped stage', () => {
  assert.deepEqual(startupStageLayout(720, 1600), { x: 0, y: 0, w: 720, h: 1600, scale: 1 });
  assert.deepEqual(startupStageLayout(1000, 1600), { x: 140, y: 0, w: 720, h: 1600, scale: 1 });
  assert.deepEqual(startupStageLayout(360, 1000), { x: 0, y: 100, w: 360, h: 800, scale: .5 });
});


test('automatic retries preserve progress and retry only failed assets and first map', async () => {
  const target = startupAssets.find(item => item.mime.startsWith('image/'))!.path;
  const calls = new Map<string, number>();
  let mapCalls = 0;
  const progress: number[] = [], retries: number[] = [];
  await preloadRuntime(async path => {
    const count = (calls.get(path) ?? 0) + 1;
    calls.set(path, count);
    if (path === target && count < 4) throw Error('temporary offline');
    return {} as CanvasImageSource;
  }, async () => {}, done => { progress.push(done); }, {
    prioritizeEntry: true,
    prepareFirstMap: async () => { if (++mapCalls < 3) throw Error('map offline'); },
    retry: (_, attempt) => retries.push(attempt),
    retryDelay: async () => {},
  });
  assert.equal(calls.get(target), 4);
  assert.ok([...calls].every(([path, count]) => path === target || count === 1));
  assert.equal(mapCalls, 3);
  assert.equal(retries.length, 5);
  assert.ok(progress.every((value, index) => index === 0 || value >= progress[index - 1]));
  assert.equal(progress.at(-1), startupAssets.length + 1);
});

test('web entry loads only login artwork and reports completion before battle media', async () => {
  const { preloadWebEntry } = await import('../src/platform/startup-preload.ts');
  const { LOGIN_IMAGES } = await import('../src/resources.ts');
  const loaded: string[] = [], progress: number[] = [];
  await preloadWebEntry(async path => { loaded.push(path); return {} as CanvasImageSource; }, done => progress.push(done));
  assert.deepEqual(loaded, [...LOGIN_IMAGES]);
  assert.deepEqual(progress, Array.from({ length: LOGIN_IMAGES.length + 1 }, (_, i) => i));
});

test('battle background preparation is single-flight and can recover after a failed attempt', async () => {
  const { createBattlePreloader } = await import('../src/platform/startup-preload.ts');
  let attempts = 0, release!: () => void;
  const gated = new Promise<void>(resolve => { release = resolve; });
  const prepare = createBattlePreloader(async () => { attempts++; if (attempts === 1) throw Error('offline'); await gated; });
  const first = prepare();
  assert.equal(first, prepare());
  await assert.rejects(first, /offline/);
  const retry = prepare();
  assert.equal(retry, prepare());
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(attempts, 2);
  release();
  await retry;
  await prepare();
  assert.equal(attempts, 2, 'successful preparation is not repeated');
});

test('web startup drains in-flight workers before exposing a retryable failure', async () => {
  let release!: () => void, settled = false;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const startup = preloadRuntime(async path => {
    if (path.includes('mode-background')) throw Error('offline');
    if (path.includes('login-screen')) await gate;
    return {} as CanvasImageSource;
  }, async () => {}, () => {}, { prioritizeEntry: true, parallel: 2 });
  void startup.catch(() => { settled = true; });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(settled, false, 'a later retry must not overlap an old worker');
  release();
  await assert.rejects(startup, /offline/);
});

test('Web loading and battle retry messages remain readable Chinese', async () => {
  const { readFile } = await import('node:fs/promises');
  const web = await readFile(new URL('../src/platform/web.ts', import.meta.url), 'utf8');
  assert.ok(web.includes('正在加载首页图片'));
  const game = await readFile(new URL('../src/battle/game.ts', import.meta.url), 'utf8');
  assert.ok(web.includes('game.preloadBattle()'));
  assert.ok(web.includes('preloadWebBackgroundImages(images)'));
  assert.ok(game.includes('战场加载失败，请点击模式重试'));
  assert.doesNotMatch(game, /\?{3,}|\uFFFD/);
  assert.doesNotMatch(web, /\?{3,}|\uFFFD/);
});
