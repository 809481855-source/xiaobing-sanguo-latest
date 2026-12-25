import assert from 'node:assert/strict';
import test from 'node:test';
import { preloadWebBackgroundImages } from '../src/platform/startup-preload.ts';
import { RUNTIME_RESOURCES } from '../src/resources.ts';
import { createImageLoader } from '../src/battle/image-loader.ts';

const image = {} as CanvasImageSource;
test('background warming is serial, yields to gameplay and covers runtime images without blocking a foreground request', async () => {
  const expected = [...new Set(RUNTIME_RESOURCES.filter(item => item.mime.startsWith('image/') && item.group !== 'login').map(item => item.path))];
  let release!: () => void, active = 0, max = 0, yields = 0;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const requested: string[] = [];
  const shared = createImageLoader(async path => {
    requested.push(path); active++; max = Math.max(max, active);
    if (path === expected[0]) await gate;
    active--; return image;
  }, 4);
  const prefetch = preloadWebBackgroundImages(shared, async () => { yields++; });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(requested, [expected[0]]);
  assert.equal(await shared(expected[1]), image, 'foreground image need not wait for the slow background image');
  release(); assert.deepEqual(await prefetch, []);
  assert.equal(yields, expected.length);
  assert.equal(new Set(requested).size, expected.length);
  assert.equal(requested.filter(path => path === expected[1]).length, 1, 'prefetch reuses the foreground cache');
  assert.ok(max <= 2);
});

test('an unavailable optional image does not stop later preloads and remains retryable', async () => {
  const first = RUNTIME_RESOURCES.find(item => item.mime.startsWith('image/') && item.group !== 'login')!.path;
  let calls = 0;
  const shared = createImageLoader(async path => {
    if (path === first && calls++ === 0) throw Error('temporary outage');
    return image;
  });
  assert.deepEqual(await preloadWebBackgroundImages(shared, async () => {}), [first]);
  assert.equal(await shared(first), image);
});
