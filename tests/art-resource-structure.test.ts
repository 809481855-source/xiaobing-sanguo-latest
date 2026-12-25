import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import test from 'node:test';
import { RUNTIME_RESOURCES } from '../src/resources.ts';
import { inspectAssets } from '../tools/assets.mjs';

test('runtime artwork has a single indexed path and existing nonempty source', async () => {
  const { runtime } = await inspectAssets();
  assert.equal(new Set(runtime.map(({ path }) => path)).size, runtime.length);
  assert.ok(runtime.every(({ path }) => !/lord-sword\.png|ultimate-guan-tornado\.png/.test(path)));
});

test('battle artwork is grouped into functional directories', () => {
  const rootImages = readdirSync('assets/battle', { withFileTypes: true })
    .filter(item => item.isFile() && /\.(png|webp|jpe?g)$/i.test(item.name))
    .map(item => item.name);
  // This retired, unreferenced file is pending removal; never allow new root images.
  assert.ok(rootImages.every(name => name === 'lord-sword.png'), rootImages.join(', '));
  for (const { path } of RUNTIME_RESOURCES) {
    if (/^assets\/battle\/cart-/.test(path) || /^assets\/battle\/lord-player/.test(path))
      assert.fail(`Artwork escaped its functional directory: ${path}`);
  }
});
