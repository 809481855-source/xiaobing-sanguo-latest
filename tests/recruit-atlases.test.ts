import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import specs from '../assets/battle/recruit-atlases.json' with { type: 'json' };
import { NEW_RECRUIT_SOURCES, NEW_RECRUIT_WALK_SOURCES } from '../src/battle/new-recruits.ts';
import { RUNTIME_RESOURCES } from '../src/resources.ts';
import { atlasImageSource, createAtlasLoader, drawAtlasCell, runtimeAtlas } from '../src/battle/trimmed-atlas.ts';

const prefix = 'assets/battle/';
const sources = [...NEW_RECRUIT_SOURCES, ...NEW_RECRUIT_WALK_SOURCES].map(([, path]) => path);
const png = (path: string) => readFile(new URL('../' + path, import.meta.url));

test('all authored recruit cels map to bounded, source-verified runtime pages', async () => {
  assert.deepEqual([...sources].sort(), Object.keys(specs).map(key => prefix + key).sort());
  const pages = [...new Set(sources.map(runtimeAtlas))];
  assert.ok(pages.length < sources.length, 'share physical textures without changing logical frames');
  let originalPixels = 0, packedPixels = 0;
  for (const path of pages) {
    const bytes = await png(path);
    const w = bytes.readUInt32BE(16), h = bytes.readUInt32BE(20);
    assert.ok(w <= 1024 && h <= 1024, `${path} exceeds mobile page target`);
    assert.equal(RUNTIME_RESOURCES.filter(entry => entry.path === path).length, 1);
    packedPixels += w*h;
  }
  for (const path of sources) {
    const spec = specs[path.slice(prefix.length) as keyof typeof specs];
    const [original, page] = await Promise.all([png(path), png(runtimeAtlas(path))]);
    assert.equal(createHash('sha256').update(original).digest('hex'), spec.sourceHash, `repack stale ${path}`);
    assert.ok(!RUNTIME_RESOURCES.some(entry => entry.path === path), `${path} should not also load as a texture`);
    originalPixels += original.readUInt32BE(16)*original.readUInt32BE(20);
    assert.equal(original.readUInt32BE(16), spec.columns*spec.cell[0]);
    assert.equal(original.readUInt32BE(20), spec.frames.length/spec.columns*spec.cell[1]);
    const draws: number[][] = [];
    const image = await createAtlasLoader(async () => ({} as CanvasImageSource))(path);
    const ctx = { drawImage(_image: CanvasImageSource, ...values: number[]) { draws.push(values); } } as unknown as CanvasRenderingContext2D;
    for (let i = 0; i < spec.frames.length; i++) {
      const frame = spec.frames[i];
      drawAtlasCell(ctx, image, i%spec.columns*spec.cell[0], Math.floor(i/spec.columns)*spec.cell[1], spec.cell[0], spec.cell[1], 0, 0, spec.cell[0], spec.cell[1]);
      if (!frame) { assert.equal(draws.length, 0); continue; }
      const [x, y, w, h, left, top] = frame;
      assert.ok(x >= 2 && y >= 2 && x+w+2 <= page.readUInt32BE(16) && y+h+2 <= page.readUInt32BE(20));
      assert.deepEqual(draws.shift(), [x,y,w,h,left,top,w,h], `${path} frame ${i}`);
    }
  }
  assert.ok(packedPixels < originalPixels * .5, `decoded pixels ${packedPixels}/${originalPixels}`);
});

test('recruit clips on the same page share one load but preserve independent layouts', async () => {
  const grouped = new Map<string, string[]>();
  for (const source of sources) {
    const page = runtimeAtlas(source);
    grouped.set(page, [...(grouped.get(page) ?? []), source]);
  }
  const group = [...grouped.values()].find(paths => paths.length > 1)!;
  assert.ok(group);
  const page = {} as CanvasImageSource;
  let calls = 0;
  const load = createAtlasLoader(async () => { calls++; return page; });
  const views = await Promise.all(group.map(load));
  assert.equal(calls, 1);
  assert.ok(views.every(view => atlasImageSource(view) === page));
  assert.notEqual(views[0], views[1]);
});

test('battle art returns packed recruit views with the same distance frame and logical anchor', async () => {
  const { loadBattleBaseArt } = await import('../src/battle/art.ts');
  const { newRecruitFrame } = await import('../src/battle/new-recruits.ts');
  const { BattleRoster } = await import('../src/battle/combat/roster.ts');
  const { BATTLE_FORMATION } = await import('./fixtures/battle.ts');
  const calls = new Map<string, number>();
  const art = await loadBattleBaseArt(async path => {
    calls.set(path, (calls.get(path) ?? 0) + 1);
    return { path } as unknown as CanvasImageSource;
  });
  for (const path of new Set(sources.map(runtimeAtlas))) assert.equal(calls.get(path), 1, path);
  for (const team of ['ally', 'enemy'] as const) {
    const roster = new BattleRoster({ ...BATTLE_FORMATION, soldiers: [] }, () => .5);
    const unit = roster.spawnRecruit({ troop: 'cavalry', team, x: 360, y: 800 }, 0, undefined, { elite: false });
    assert.equal(unit.recruitKind, 'troop5');
    Object.assign(unit, { mode: 'chasing', aimX: 1, aimY: 0, walkDistance: 16 });
    const frame = newRecruitFrame(art, unit, 2)!;
    assert.deepEqual(frame.cell, { w: 184, h: 152, footX: 92, footY: 126 });
    assert.equal(frame.sourceX, 2*184);
    const used = atlasImageSource(frame.image) as unknown as { path: string };
    assert.equal(used.path, runtimeAtlas(NEW_RECRUIT_WALK_SOURCES.find(([key]) => key === 'troop5East')![1]));
    let drawn = false;
    const ctx = { drawImage(image: CanvasImageSource) { assert.equal(image, used as unknown as CanvasImageSource); drawn = true; } } as unknown as CanvasRenderingContext2D;
    drawAtlasCell(ctx, frame.image, frame.sourceX, frame.sourceY, 184, 152, 0, 0, 184, 152);
    assert.equal(drawn, true);
  }
});

test('build validation rejects stale source pixels or changed registrations', async () => {
  const { verifyRecruitAtlasSources } = await import('../tools/verify-recruit-atlases.mjs');
  await verifyRecruitAtlasSources('');
  await assert.rejects(verifyRecruitAtlasSources('', async (path: string) => {
    const data = await readFile(path);
    return path === sources[0] ? Buffer.concat([data, Buffer.from([0])]) : data;
  }), /Recruit atlas stale/);
  const page = runtimeAtlas(sources[0]);
  await assert.rejects(verifyRecruitAtlasSources('', async (path: string) => {
    const data = await readFile(path);
    return path === page ? Buffer.concat([data, Buffer.from([0])]) : data;
  }), /Recruit atlas page stale/);
  const { [sources[0].slice(prefix.length)]: _missing, ...incomplete } = specs;
  await assert.rejects(verifyRecruitAtlasSources('', readFile, incomplete), /sources changed/);
});
