import { demonLubuEntrancePose } from '../src/story/demon-lubu-entrance.ts';
import { drawDemonLubuEntrance } from '../src/battle/demon-lubu-fx.ts';
﻿import test from 'node:test';
import assert from 'node:assert/strict';
import { demonLubuSlamFrame, demonLubuSummonFrame, drawDemonLubuEffects } from '../src/battle/demon-lubu-fx.ts';
import { DEMON_LUBU_SKILLS, DemonLubuSkills } from '../src/story/demon-lubu-skills.ts';
import type { Art } from '../src/battle/art.ts';

test('slam body strikes on the combat impact time, not during the leap', () => {
  const impact = DEMON_LUBU_SKILLS.slam.impactDelay;
  assert.equal(demonLubuSlamFrame(0), 0);
  assert.equal(demonLubuSlamFrame(impact - .001), 1);
  assert.equal(demonLubuSlamFrame(impact), 2);
  assert.equal(demonLubuSlamFrame(impact + .21), 3);
});

test('summon holds its release pose and returns through the existing cels without changing combat timing', () => {
  const release = DEMON_LUBU_SKILLS.horses.releaseDelay;
  assert.equal(demonLubuSummonFrame(0), 0);
  assert.equal(demonLubuSummonFrame(release), 15);
  assert.equal(demonLubuSummonFrame(release + .15), 15);
  assert.ok(demonLubuSummonFrame(release + .6) < 15);
  assert.equal(demonLubuSummonFrame(release + 1.2), 0);
});

test('side-view spirit horses remain upright on vertical travel and mirror only for leftward motion', () => {
  const actions: string[] = [];
  const ctx = { save() {}, restore() {}, translate() {}, rotate() { actions.push('rotate'); },
    scale(x: number) { actions.push('scale:' + x); }, drawImage() { actions.push('draw'); } } as unknown as CanvasRenderingContext2D;
  const skills = new DemonLubuSkills();
  skills.horses.push({ origin: {x:100,y:100}, dir: {x:0,y:1}, previous: 40, at: 0, hits: new Set() },
    { origin: {x:100,y:100}, dir: {x:-1,y:0}, previous: 40, at: 0, hits: new Set() });
  const art = { demonLubu: { ghostHorse: { width: 960, height: 864 } } } as unknown as Art;
  drawDemonLubuEffects(ctx, art, skills, .5);
  assert.deepEqual(actions, ['draw', 'scale:-1', 'draw']);
});

test('contact burst appears only for a confirmed damage impact, and expires without changing damage', async () => {
  const { applyDamage } = await import('../src/battle/combat/damage.ts');
  const { drawDemonLubuImpact } = await import('../src/battle/demon-lubu-fx.ts');
  const target = { id: 't', kind: 'soldier', team: 'ally', hp: 30, maxHp: 30, x: 100, y: 700, radius: 12 } as import('../src/battle/combat/model.ts').Soldier;
  const impacts: import('../src/battle/combat/model.ts').Impact[] = [];
  const hits: import('../src/battle/combat/model.ts').Damage[] = [
    { target, team: 'enemy', kind: 'melee', amount: 30, demonLubuImpact: true },
    { target, team: 'enemy', kind: 'melee', amount: 30, demonLubuImpact: true },
  ];
  applyDamage(hits, impacts, [], [], 2, () => .5);
  assert.equal(target.hp, 0); assert.equal(impacts.length, 1);
  assert.equal(impacts[0].damage, 30); assert.equal(impacts[0].demonLubuImpact, true);
  let count = 0;
  const ctx = { drawImage() { count++; } } as unknown as CanvasRenderingContext2D;
  const art = { demonLubu: { impactFx: { width: 960, height: 949 } } } as unknown as Art;
  drawDemonLubuImpact(ctx, art, impacts[0], 2);
  drawDemonLubuImpact(ctx, art, impacts[0], 2.5);
  assert.equal(count, 1);
});

 test('individual spirit horse rendering uses its swept ground position without duplicate cast rendering', async () => {
  const { drawDemonLubuHorse } = await import('../src/battle/demon-lubu-fx.ts');
  const calls: string[] = [];
  const ctx = { save() {}, restore() {}, translate(x: number, y: number) { calls.push(`${x},${y}`); },
    scale() {}, drawImage() { calls.push('draw'); } } as unknown as CanvasRenderingContext2D;
  const skills = new DemonLubuSkills();
  const horse = { origin: { x: 100, y: 200 }, dir: { x: 0, y: 1 }, previous: 75, at: 0, hits: new Set<string>() };
  skills.horses.push(horse);
  const art = { demonLubu: { ghostHorse: { width: 960, height: 864 } } } as unknown as Art;
  drawDemonLubuEffects(ctx, art, skills, .5, false);
  assert.deepEqual(calls, []);
  drawDemonLubuHorse(ctx, art, horse, .5);
  assert.deepEqual(calls, ['100,275', 'draw']);
});


test('teleport plays the existing flash once at each endpoint and expires on combat time', () => {
  const drawn: number[][] = [];
  const ctx = { drawImage(...args: unknown[]) { drawn.push(args.slice(-4) as number[]); } } as unknown as CanvasRenderingContext2D;
  const art = { demonLubu: { impactFx: { width: 960, height: 960 } } } as unknown as Art;
  const skills = new DemonLubuSkills();
  skills.teleport = { from: { x: 100, y: 900 }, to: { x: 360, y: 550 }, at: 2 };
  drawDemonLubuEffects(ctx, art, skills, 2.1, false);
  assert.deepEqual(drawn, [[20,780,160,160],[280,430,160,160]]);
  drawDemonLubuEffects(ctx, art, skills, 2.5, false);
  assert.equal(drawn.length, 2);
});


test('rift opens behind the emerging boss then closes before the final seamless handoff', () => {
  const early = demonLubuEntrancePose(.25, 360, 550)!;
  const middle = demonLubuEntrancePose(1.2, 360, 550)!;
  const late = demonLubuEntrancePose(2.79, 360, 550)!;
  assert.ok(early.open > 0); assert.equal(early.bodyAlpha, 0);
  assert.ok(middle.bodyAlpha > 0 && middle.bodyAlpha <= 1);
  assert.equal(late.bodyAlpha, 1); assert.equal(late.bodyY, 550); assert.equal(late.bodyScale, 1);
  assert.ok(late.open < .01); assert.equal(demonLubuEntrancePose(2.8, 360, 550), undefined);
  const calls: string[] = [];
  const riftBoxes: number[][] = [];
  const ctx = { globalAlpha: 1, save() {}, restore() {}, translate() {}, scale() {}, rotate() {},
    drawImage(image: unknown, ...args: number[]) { calls.push(image === rift ? 'rift' : 'boss'); if (image === rift) riftBoxes.push(args); } } as unknown as CanvasRenderingContext2D;
  const rift = { width: 960, height: 1707 }, idle = { width: 360, height: 456 };
  const art = { demonLubu: { idle, entranceRift: rift } } as unknown as Art;
  drawDemonLubuEntrance(ctx, art, middle);
  assert.deepEqual(calls, ['rift', 'boss']);
  assert.deepEqual(riftBoxes, [[-165, -260, 330, 520]]);
  assert.ok(riftBoxes[0][2] > 176 && riftBoxes[0][3] > 235, 'opening fits the full-size boss');
});


test('top-down fan grows from the landing point, reaches the damage frame on impact and faces the target', () => {
  const frames: { sx: number; sy: number; rect: number[]; angle: number }[] = [];
  let angle = 0;
  const ctx = {save() {}, restore() {}, translate() {}, rotate(a: number) {angle = a;},
    drawImage(_image: unknown, sx: number, sy: number, _sw: number, _sh: number, ...rect: number[]) {
      frames.push({sx, sy, rect, angle});
    }} as unknown as CanvasRenderingContext2D;
  const skills = new DemonLubuSkills();
  skills.cast = {kind: 'slam', at: 10, origin: {x:360,y:550}, landing: {x:360,y:800}, dir: {x:0,y:1}, applied: false};
  const art = {demonLubu: {slamFx: {width:2048,height:2048}}} as unknown as Art;
  drawDemonLubuEffects(ctx, art, skills, 10.65, false); assert.equal(frames.length, 0);
  drawDemonLubuEffects(ctx, art, skills, 10.665, false);
  drawDemonLubuEffects(ctx, art, skills, 10.785, false);
  skills.cast.applied = true;
  drawDemonLubuEffects(ctx, art, skills, 10.905, false);
  drawDemonLubuEffects(ctx, art, skills, 11.105, false);
  drawDemonLubuEffects(ctx, art, skills, 11.31, false);
  assert.deepEqual(frames.map(f => [f.sx,f.sy]), [[0,0],[0,512],[0,1024],[0,1536]]);
  assert.ok(frames.every(f => f.angle === 0));
  assert.ok(frames.every(f => f.rect[0] === -250 && f.rect[2] === 500 && f.rect[3] === 300));
  for (const [i, top] of [55,31,28,26].entries())
    assert.ok(Math.abs(frames[i].rect[1] + top / 512 * 300) < 1e-9, 'frame apex stays at the landing point');
  frames.length = 0; skills.cast.dir = {x:1,y:0};
  drawDemonLubuEffects(ctx, art, skills, 10.905, false);
  assert.equal(frames[0].angle, -Math.PI / 2);
});

test('entrance flourish animates and settles back to the exact idle pose', () => {
  const first = demonLubuEntrancePose(.8, 360, 550)!;
  const second = demonLubuEntrancePose(1.5, 360, 550)!;
  const end = demonLubuEntrancePose(2.5, 360, 550)!;
  assert.ok(first.flourishAlpha > 0 && second.flourishAlpha > 0);
  assert.ok(first.flourishFrame > second.flourishFrame);
  assert.equal(end.flourishAlpha, 0);
  assert.equal(end.bodyY, 550);
});

test('entrance shows one animated body at fade-in and aligns the flourish before the short idle handoff', () => {
  const opening = demonLubuEntrancePose(.65, 360, 550)!;
  const handoff = demonLubuEntrancePose(2.125, 360, 550)!;
  const settled = demonLubuEntrancePose(2.25, 360, 550)!;
  assert.equal(opening.flourishAlpha, 1, 'no competing idle silhouette during the entrance fade-in');
  assert.ok(handoff.flourishAlpha > 0 && handoff.flourishAlpha < 1);
  assert.equal(handoff.flourishFrame, 0);
  assert.equal(settled.flourishAlpha, 0);
  const drawn: { image: unknown; dest: number[] }[] = [];
  const ctx = { globalAlpha: 1, save() {}, restore() {}, translate() {}, scale() {},
    drawImage(image: unknown, ...args: number[]) { drawn.push({ image, dest: args.slice(-4) }); } } as unknown as CanvasRenderingContext2D;
  const idle = { width: 360, height: 480 }, summonA = { width: 948, height: 960 };
  drawDemonLubuEntrance(ctx, { demonLubu: { idle, summonA } } as unknown as Art, opening);
  assert.deepEqual(drawn.find(call => call.image === summonA)?.dest, [-110, -198, 220, 220]);
});
