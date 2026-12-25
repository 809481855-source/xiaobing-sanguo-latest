import test from 'node:test';
import assert from 'node:assert/strict';
import { validateLiveSnapshot } from '../tools/live-snapshot.mjs';

const bundle = 'game-0123456789abcdef.js';
const pack = 'battle-assets-0123456789abcdef.bin';
const index = `<html><head><link rel="stylesheet" href="style.css?v=123"><script id="startup-asset-packs" type="application/json">{"assets/foo.png":"${pack}"}</script></head><body><script type="module" src="${bundle}"></script></body></html>`;
function snapshot() { return new Map([['index.html', Buffer.from(index)], [bundle, Buffer.from('code')],
  ['style.css', Buffer.from('style')], [pack, Buffer.from('pack')]]); }

test('live snapshot only accepts a complete matching entry, script, stylesheet and packs', () => {
  assert.doesNotThrow(() => validateLiveSnapshot(snapshot()));
  for (const path of ['index.html', bundle, 'style.css', pack]) {
    const files = snapshot(); files.delete(path);
    assert.throws(() => validateLiveSnapshot(files), /Live build|Incomplete live index/);
  }
  const files = snapshot(); files.set(pack, Buffer.alloc(0));
  assert.throws(() => validateLiveSnapshot(files), /missing resource/);
});
