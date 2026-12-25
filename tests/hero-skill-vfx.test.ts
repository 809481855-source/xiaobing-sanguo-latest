import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import manifest from '../assets/battle/vfx/hero-skill-sequences.json' with { type: 'json' };
import { RUNTIME_RESOURCES } from '../src/resources.ts';
import { runtimeAtlas } from '../src/battle/trimmed-atlas.ts';
import { HERO_SKILL_PRESETS } from '../src/battle/combat/skill-presets.ts';
import { drawImpactFx } from '../src/battle/attack-fx.ts';
import { battleShake } from '../src/battle/camera-shake.ts';
import { drawHeroSkillCue } from '../src/battle/hero-skill-fx.ts';
import { SKILL_BURST_TIME } from '../src/battle/skill-impact-fx.ts';
import type { SkillImpact } from '../src/battle/skill-impact-fx.ts';

const baseHit: SkillImpact = { x: 360, y: 820, at: 1, kind: 'wave', style: 'halberd', target: 'soldier', targetId: 'target',
  team: 'ally', damage: 16, direction: { dirX: 0, dirY: -1 } };

test('all nine live hero styles ship distinct transparent PNG sheets from VFX Studio', async () => {
  const expected = Object.values(HERO_SKILL_PRESETS).map(preset => preset.active.currentFx);
  assert.deepEqual(Object.keys(manifest.styles).filter(key => expected.includes(key)).sort(), expected.sort());
  const jobs = new Set<string>();
  for (const [style, clip] of Object.entries(manifest.styles)) {
    assert.match(clip.imageJob, /^[a-f0-9]{32}$/);
    jobs.add(clip.imageJob);
    assert.equal(clip.file, `hero-skill-${style}.png`);
    assert.ok(clip.flightFrames > 0 && clip.hitFrames > 0);
    assert.match(clip.hitJob, /^[a-f0-9]{32}$/);
    const path = 'assets/battle/vfx/' + clip.file;
    assert.ok(RUNTIME_RESOURCES.some(entry => entry.path === runtimeAtlas(path) && entry.mime === 'image/png'));
    const png = await readFile(new URL('../' + path, import.meta.url));
    assert.equal(png.toString('ascii', 12, 16), 'IHDR');
    assert.equal(png.readUInt32BE(16), clip.width * clip.columns);
    assert.equal(png.readUInt32BE(20), clip.height * Math.ceil((clip.flightFrames + clip.hitFrames) / clip.columns));
    assert.equal(png[25], 6, 'PNG must preserve RGBA');
  }
  assert.ok(jobs.size >= expected.length);
  assert.ok(RUNTIME_RESOURCES.some(entry => entry.path === runtimeAtlas('assets/battle/vfx/hero-skill-particles.png')));
});

test('confirmed directional hits advance the PNG frames, expire, and scale down at a low render budget', () => {
  const image = {} as CanvasImageSource;
  const calls: number[][] = [], angles: number[] = [], locations: number[][] = [];
  let depth = 0;
  const ctx = new Proxy({
    save() { depth++; }, restore() { depth--; },
    drawImage(source: CanvasImageSource, ...rect: number[]) { assert.equal(source, image); calls.push(rect); },
    rotate(angle: number) { angles.push(angle); },
    translate(x: number, y: number) { locations.push([x,y]); },
  }, { get: (target, key) => key in target ? Reflect.get(target, key) : () => {} }) as unknown as CanvasRenderingContext2D;
  for (const [key, clip] of Object.entries(manifest.styles)) {
    if (!['jade','twin','iron','thunder','halberd','wind','petal','shadow','flame'].includes(key)) continue;
    calls.length = 0;
    const style = key as SkillImpact['style'];
    const art = { [style]: image };
    const hit = Object.freeze({ ...baseHit, style });
    drawImpactFx(ctx, hit, 1, true, art);
    drawImpactFx(ctx, hit, 1 + SKILL_BURST_TIME * .76, true, art);
    drawImpactFx(ctx, hit, .9, true, art);
    drawImpactFx(ctx, hit, 1.4, true, art);
    drawImpactFx(ctx, hit, 1, false, art);
    drawImpactFx(ctx, hit, 1 + SKILL_BURST_TIME * .75, false, art);
    assert.equal(calls.length, 3);
    const w = clip.hitWidth, h = w * clip.height / clip.width;
    const cell = (index: number) => [(index % clip.columns) * clip.width,
      Math.floor(index / clip.columns) * clip.height, clip.width, clip.height];
    assert.deepEqual(calls[0], [...cell(clip.flightFrames), -w / 2, -h / 2, w, h]);
    assert.deepEqual(calls[1].slice(0, 4), cell(clip.flightFrames + Math.floor(.76 * clip.hitFrames)));
    assert.equal(calls[2][6], w * .56);
    assert.equal(depth, 0);
  }
  assert.ok(angles.every(angle => angle === -Math.PI / 2));
  assert.ok(locations.every(([x,y]) => x === baseHit.x && y === baseHit.y));
});

test('hero wave criticals and contacts with armor do not shake the camera', () => {
  const critical = { ...baseHit, critical: true };
  const armor = { ...baseHit, target: 'cart' } as const;
  for (const impacts of [[baseHit], [critical], [armor], [critical, armor]]) {
    assert.deepEqual(battleShake({ carts: {}, impacts, shellMisses: [] }, 1), { x: 0, y: 0 });
  }
});


test('the purple strip follows the exact casting line and expires without changing damage state', () => {
  const transforms: number[][] = [];
  const ctx = new Proxy({ translate(...v: number[]) { transforms.push(v); }, drawImage(_im: CanvasImageSource, ...v: number[]) { transforms.push(v); } }, {
    get: (target, key) => Reflect.get(target, key) ?? (() => {}),
  }) as unknown as CanvasRenderingContext2D;
  const cue = { kind: 'beam', style: 'thunder', x: 200, y: 700, dirX: 0, dirY: -1, length: 420, at: 1 } as const;
  const art = { thunder: {} as CanvasImageSource };
  drawHeroSkillCue(ctx, art, cue, .9);
  drawHeroSkillCue(ctx, art, cue, 1.3);
  assert.equal(transforms.length, 0);
  drawHeroSkillCue(ctx, art, cue, 1.05);
  assert.deepEqual(transforms[0], [200, 490]);
  assert.equal(transforms[1][6], 420 * 1.035);
});
