import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { BATTLE_BACKGROUNDS } from '../src/battle/background-catalog.ts';
import { RUNTIME_RESOURCES } from '../src/resources.ts';
import { wechatAssetPackage, wechatAssetPath, BACKGROUND_PACKAGES } from '../src/platform/wechat-package.ts';
import nativeVariants from '../src/platform/wechat-image-variants.json' with { type: 'json' };
import webVariants from '../web/optimized/manifest.json' with { type: 'json' };

// 来源清单由 tools/import-extra-backgrounds.py 从原始素材目录生成；缺失时不冒充通过，只跳过并写明原因。
const provenanceFile = new URL('../assets/battle/backgrounds/extra-backgrounds.json', import.meta.url);
const provenance = await readFile(provenanceFile, 'utf8').then(JSON.parse, () => null) as
  Record<string, { outputSha256: string; outputBytes: number; sourceBytes: number; width: number; height: number }> | null;

const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

test('the five original-sized lossless map files join the old maps and have unique native subpackages',
  { skip: provenance ? false : '缺少 assets/battle/backgrounds/extra-backgrounds.json（需 tools/import-extra-backgrounds.py 从原始素材生成）' },
  async () => {
  if (!provenance) return;
  assert.equal(BATTLE_BACKGROUNDS.length, 10);
  assert.equal(new Set(BATTLE_BACKGROUNDS.map(map => map.path)).size, 10);
  assert.equal(new Set(BACKGROUND_PACKAGES).size, 10);
  for (const [name, meta] of Object.entries(provenance)) {
    const map = BATTLE_BACKGROUNDS.find(map => map.id === name);
    assert.ok(map, name);
    const bytes = await readFile(new URL('../' + map.path, import.meta.url));
    assert.equal(bytes.toString('ascii', 0, 4), 'RIFF');
    assert.equal(bytes.toString('ascii', 8, 12), 'WEBP');
    assert.equal(bytes.toString('ascii', 12, 16), 'VP8L', 'must use lossless WebP');
    assert.equal(digest(bytes), meta.outputSha256);
    assert.equal(bytes.length, meta.outputBytes);
    assert.ok(meta.outputBytes < meta.sourceBytes);
    assert.deepEqual([meta.width, meta.height], name === 'night' ? [720, 1600] : [841, 1870]);
    assert.equal(wechatAssetPackage(map.path), `terrain-${name}`);
    assert.equal(wechatAssetPath(map.path), `terrain-${name}/${map.path}`);
    assert.ok(RUNTIME_RESOURCES.some(item => item.path === map.path && item.mime === 'image/webp' && item.group === 'battle-backgrounds'));
  }
});

test('each optional WeChat WebP has the exact verified web variant and no logical path collision', () => {
  const runtime = new Set<string>(RUNTIME_RESOURCES.map(item => item.path));
  const packaged = RUNTIME_RESOURCES.map(item => wechatAssetPath(item.path));
  assert.equal(new Set(packaged).size, packaged.length);
  for (const [source, variant] of Object.entries(nativeVariants)) {
    assert.ok(runtime.has(source), source);
    assert.deepEqual(variant, (webVariants as Record<string, {file: string; sha256: string}>)[source]);
    assert.ok(wechatAssetPath(source).endsWith('.webp'));
  }
});
