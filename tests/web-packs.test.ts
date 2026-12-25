import assert from 'node:assert/strict';
import test from 'node:test';
import { createWebPackLoader, unpackWebPack } from '../src/platform/web-packs.ts';

const makePack = (index: Record<string, [number, number, string]>, payload: number[] = [11, 22, 33, 44]) => {
  const data = new TextEncoder().encode(JSON.stringify(index));
  const bytes = new Uint8Array(4 + data.length + payload.length);
  new DataView(bytes.buffer).setUint32(0, data.length);
  bytes.set(data, 4);
  bytes.set(payload, 4 + data.length);
  return bytes.buffer;
};

test('web packs retain the exact PNG/WebP and audio bytes, rejecting truncated entries', async () => {
  const decoded = unpackWebPack(makePack({ 'one.png': [0, 2, 'image/webp'], 'two.mp3': [2, 2, 'audio/wav'] }));
  assert.equal(decoded.get('one.png')?.type, 'image/webp');
  assert.deepEqual(new Uint8Array(await decoded.get('one.png')!.arrayBuffer()), Uint8Array.of(11, 22));
  assert.deepEqual(new Uint8Array(await decoded.get('two.mp3')!.arrayBuffer()), Uint8Array.of(33, 44));
  assert.throws(() => unpackWebPack(makePack({ 'one.png': [2, 3, 'image/png'] })), /Invalid web asset pack entry/);
});

test('a failed pack falls back once per file without retrying the pack or affecting other packs', async () => {
  const requested: string[] = [];
  const load = createWebPackLoader({ 'one.png': 'down.bin', 'two.png': 'down.bin', 'audio.wav': 'ok.bin' },
    { request: async input => {
      requested.push(String(input));
      if (input === 'down.bin') return new Response(null, { status: 503 });
      return new Response(makePack({ 'audio.wav': [0, 4, 'audio/wav'] }));
    } });
  assert.equal(await load('map.jpg'), undefined);
  assert.deepEqual(requested, []);
  const [one, two, audio] = await Promise.all([load('one.png'), load('two.png'), load('audio.wav')]);
  assert.equal(one, undefined);
  assert.equal(two, undefined);
  assert.equal(audio?.type, 'audio/wav');
  assert.equal(await load('one.png'), undefined);
  assert.deepEqual(requested, ['down.bin', 'ok.bin']);
});

test('a working pinned mirror wins when the origin stalls and cancels the redundant transfer', async () => {
  const urls: string[] = [];
  let canceled = false;
  const load = createWebPackLoader({ 'sprite.png': 'a.bin' }, { mirror: 'https://mirror.invalid/', mirrorDelayMs: 0,
    request: async (url, init) => {
      urls.push(String(url));
      if (url !== 'a.bin') return new Response(makePack({ 'sprite.png': [0, 4, 'image/png'] }));
      return new Promise((_, reject) => init?.signal?.addEventListener('abort', () => {
        canceled = true;
        reject(Error('canceled'));
      }));
    } });
  assert.equal((await load('sprite.png'))?.type, 'image/png');
  assert.equal(canceled, true);
  assert.deepEqual(urls, ['a.bin', 'https://mirror.invalid/a.bin']);
});

test("web packs are fetched only when their own assets are requested", async () => {
  const requests: string[] = [];
  const load = createWebPackLoader({ "first.png": "first.bin", "later.png": "later.bin" }, {
    request: async input => {
      requests.push(String(input));
      const name = input === "first.bin" ? "first.png" : "later.png";
      return new Response(makePack({ [name]: [0, 4, "image/png"] }));
    },
  });
  assert.equal((await load("first.png"))?.type, "image/png");
  assert.deepEqual(requests, ["first.bin"], "loading an entry image must not prefetch unrelated battle packs");
  assert.equal((await load("later.png"))?.type, "image/png");
  assert.deepEqual(requests, ["first.bin", "later.bin"]);
});

test("on-demand packs preserve the four-request limit and queue later requested packs", async () => {
  const started: string[] = [];
  const release: (() => void)[] = [];
  const index = Object.fromEntries(Array.from({ length: 5 }, (_, i) => [`asset-${i}.png`, `pack-${i}.bin`]));
  const load = createWebPackLoader(index, { request: async input => {
    const file = String(input), i = Number(file.match(/\d+/)![0]);
    started.push(file);
    await new Promise<void>(resolve => release.push(resolve));
    return new Response(makePack({ [`asset-${i}.png`]: [0, 4, "image/png"] }));
  } });
  const jobs = Array.from({ length: 5 }, (_, i) => load(`asset-${i}.png`));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(started.length, 4);
  release[0]();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(started.length, 5);
  release.slice(1).forEach(done => done());
  assert.equal((await Promise.all(jobs)).filter(Boolean).length, 5);
});

test('story JPEGs can be loaded from the same byte-exact on-demand packs', async () => {
  const decoded = unpackWebPack(makePack({ 'assets/story/field.jpg': [0, 4, 'image/jpeg'] }));
  assert.equal(decoded.get('assets/story/field.jpg')?.type, 'image/jpeg');
  assert.deepEqual(new Uint8Array(await decoded.get('assets/story/field.jpg')!.arrayBuffer()), Uint8Array.of(11, 22, 33, 44));
});
