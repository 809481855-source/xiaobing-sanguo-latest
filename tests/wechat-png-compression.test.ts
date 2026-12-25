import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { crc32, deflateSync, inflateSync } from 'node:zlib';
import { wechatAssetPath } from '../src/platform/wechat-package.ts';
import nativeVariants from '../src/platform/wechat-image-variants.json' with { type: 'json' };
import { copyRuntimeAssets, packRuntimeAssets, projectRoot } from '../tools/assets.mjs';
import { repackRgbaPng } from '../tools/repack-png-idat.mjs';

const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const keys = ['troop-attacks-ally-01', 'troop-attacks-enemy-01', 'elite-attacks-01', 'hero-attacks-03']
  .map(name => `assets/battle/atlases/${name}.png`);
const rgba = Buffer.alloc(32 * 129);
for (let i = 0; i < rgba.length; i++) rgba[i] = i % 129 ? i % 255 : 0;
const header = Buffer.from([0,0,0,32,0,0,0,32,8,6,0,0,0]);

function chunk(type: string, bytes = Buffer.alloc(0)) {
  const payload = Buffer.concat([Buffer.from(type), bytes]);
  const crc = Buffer.alloc(4), size = Buffer.alloc(4);
  size.writeUInt32BE(bytes.length); crc.writeUInt32BE(crc32(payload));
  return Buffer.concat([size, payload, crc]);
}
function png(raw = rgba, extra: Buffer[] = [], level = 0) {
  return Buffer.concat([signature, chunk('IHDR', header), ...extra, chunk('IDAT', deflateSync(raw,{level,memLevel:9})), chunk('IEND')]);
}
function parse(input: Buffer) {
  // An independent parser verifies CRC, payload bytes and unchanged header/terminator.
  const chunks: { name: string; bytes: Buffer }[] = [];
  assert.deepEqual(input.subarray(0,8), signature);
  for (let offset = 8; offset < input.length;) {
    const len = input.readUInt32BE(offset), crcAt = offset + len + 8;
    assert.equal(input.readUInt32BE(crcAt), crc32(input.subarray(offset + 4,crcAt)));
    chunks.push({ name:input.toString('ascii',offset+4,offset+8), bytes:input.subarray(offset+8,crcAt) });
    offset = crcAt + 4;
  }
  return {
    chunks,
    scanlines:inflateSync(Buffer.concat(chunks.filter(c => c.name === 'IDAT').map(c => c.bytes))),
    fixed:chunks.filter(c=>c.name !== 'IDAT'),
  };
}

test('each allowlisted runtime atlas stays bit-identical when decoded, with valid chunk CRC and unchanged framing', async () => {
  for (const name of keys) {
    const source = await readFile(join(projectRoot,name)), output = repackRgbaPng(source);
    const previous = parse(source), next = parse(output);
    assert.ok(output.length < source.length, name);
    assert.deepEqual(next.scanlines, previous.scanlines, name);
    assert.deepEqual(next.fixed, previous.fixed, name);
    assert.equal(next.chunks[0].name,'IHDR');
    assert.equal(next.chunks.at(-1)?.name,'IEND');
    assert.ok(next.chunks.slice(1,-1).every(c=>c.name==='IDAT' && c.bytes.length <= 65_536));
  }
});

test('unsupported, invalid, and already efficient PNGs are returned byte-for-byte', () => {
  const badCrc = png(); badCrc[40] ^= 1;
  const badFilter = Buffer.from(rgba); badFilter[0] = 6;
  const badSize = png(rgba.subarray(1));
  const unsupported = png(rgba,[chunk('tEXt',Buffer.from('Author\0x'))]);
  const extraAfterEnd = Buffer.concat([png(),Buffer.from([0])]);
  const efficient = png(rgba,[],9);
  for (const value of [Buffer.from('not a PNG'),badCrc,png().subarray(0,-1),png(badFilter),badSize,unsupported,extraAfterEnd,efficient]) {
    assert.equal(repackRgbaPng(value), value);
  }
});

test('WeChat uses verified lossless variants while web, offline and unlisted files stay unchanged', async t => {
  const parent = await realpath(tmpdir());
  const root = await mkdtemp(join(parent,'xiaobing-wechat-webp-'));
  t.after(async () => { assert.equal(dirname(await realpath(root)),parent); await rm(root,{recursive:true}); });
  const paths = [keys[0], 'assets/battle/atlases/not-on-allowlist.png'];
  const variant = nativeVariants[paths[0] as keyof typeof nativeVariants];
  assert.ok(variant);
  const original = await readFile(join(projectRoot, paths[0]));
  const encoded = await readFile(join(projectRoot, 'web/optimized', variant.file));
  const other = png();
  const index = paths.map(path => ({ path, mime:'image/png' as const, phase:'battle' as const }));
  await mkdir(join(root,'assets/battle/atlases'),{recursive:true});
  await mkdir(join(root,'web/optimized'),{recursive:true});
  await writeFile(join(root,paths[0]),original);
  await writeFile(join(root,paths[1]),other);
  await writeFile(join(root,'web/optimized',variant.file),encoded);
  await copyRuntimeAssets(root,'web',index);
  await copyRuntimeAssets(root,'wechat',index);
  assert.deepEqual(await readFile(join(root,'dist/web',paths[0])),original);
  assert.deepEqual(await readFile(join(root,paths[0])),original);
  assert.deepEqual(await readFile(join(root,'dist/wechat',wechatAssetPath(paths[0]))),encoded);
  assert.deepEqual(await readFile(join(root,'dist/wechat',wechatAssetPath(paths[1]))),other);
  const offline = await packRuntimeAssets(root,index);
  assert.equal(offline[paths[0]],'data:image/png;base64,'+original.toString('base64'));
});
