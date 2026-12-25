import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import test from 'node:test';
import type { Art } from '../src/battle/art.ts';
import { HERO_DIRECTION_FRAMES, STANDARD_HERO_NAMES } from '../src/battle/catalog.ts';
import type { HeroSprite } from '../src/battle/catalog.ts';
import { STRIKE_TIME } from '../src/battle/combat/config.ts';
import { createBattleFormation } from '../src/battle/combat/formation.ts';
import type { Soldier } from '../src/battle/combat/model.ts';
import { drawField } from '../src/battle/field.ts';
import { HERO_ATTACK_CELL as cell, HERO_ATTACK_DIRECTIONS, HERO_SOURCE_BODY, heroAtlasRenderScale, heroSourceEyeHeight, heroAttackAtlases } from '../src/battle/hero-attack-atlas.ts';
import { heroAttackColumn, heroCombatFrame, heroFrame, scientistFacingFrame } from '../src/battle/hero-sprite.ts';
import { battleLayout } from '../src/battle/layout.ts';
import { BattleState } from '../src/battle/state.ts';
import { ChallengeState } from '../src/challenge/state.ts';
import { bindAtlas, runtimeAtlas } from '../src/battle/trimmed-atlas.ts';
import { HERO_ATTACK_IMAGES } from '../src/resources.ts';
import { SCIENTIST_DIRECTIONS } from '../src/battle/scientist-anatomy.ts';
import { PORTAL_ART } from '../src/story/assets.ts';

const heroes = Object.keys(STANDARD_HERO_NAMES) as HeroSprite[];
const rows = Object.fromEntries(HERO_ATTACK_DIRECTIONS.map(facing => [facing, 'fixture']));
const marker = { key: 'attack atlas' } as unknown as CanvasImageSource;
const zombie = { key: 'scientist second form' } as unknown as CanvasImageSource;
const atlas = { image: marker, directions: rows };
const art: Art = { heroAttacks: Object.fromEntries(heroes.map(hero => [hero, atlas])) };
const vectors = [[0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]];

function soldier(): Soldier {
  const state = new BattleState(createBattleFormation(() => .36));
  state.action('start');
  for (let i = 0; i < 3; i++) state.advance(.25);
  const unit = state.combat.soldiers.find(unit => unit.hero);
  assert.ok(unit);
  return unit;
}

test('all heroes switch only the source cel across eight turns and four attack phases', () => {
  const unit = soldier();
  const time = 10;
  const directionalArt: Art = { ...art, ...Object.fromEntries(Object.keys(HERO_DIRECTION_FRAMES).map(key => [key, marker])) };
  for (const hero of heroes) for (const [row, [aimX, aimY]] of vectors.entries()) {
    Object.assign(unit, { targetId: 'target', aimX, aimY, mode: 'idle', swingAt: undefined,
      strikeUntil: 0, strikeDirection: { dirX: aimX, dirY: aimY } });
    for (const [col, t] of [time, time, time, time + STRIKE_TIME * .75].entries()) {
      if (col === 1) Object.assign(unit, { mode: 'windup', swingAt: time + .04 });
      if (col === 2) Object.assign(unit, { mode: 'idle', swingAt: undefined, strikeUntil: time + STRIKE_TIME });
      const frame = heroCombatFrame(directionalArt, hero, unit, t, true);
      assert.equal(frame.image, marker);
      assert.deepEqual(frame.source, { x: col * cell.w, y: row * cell.h }, `${hero} / row ${row} / col ${col}`);
      assert.deepEqual([frame.w, frame.h, frame.footX, frame.footY, frame.scale],
        [cell.w, cell.h, cell.footX, cell.footY, heroAtlasRenderScale(hero)]);
    }
    assert.deepEqual(heroCombatFrame(directionalArt, hero, unit, time, false).source, { x: 0, y: HERO_ATTACK_DIRECTIONS.indexOf('south') * cell.h });
  }
});

test('attack atlas selects ready, windup, release and follow-through from simulation time', () => {
  const unit = soldier();
  const time = 10;
  Object.assign(unit, { targetId: 'target', aimX: 1, aimY: 0, mode: 'windup', swingAt: time });
  assert.equal(heroAttackColumn(unit, time - unit.stats.windup), 0);
  assert.equal(heroAttackColumn(unit, time - .02), 1);
  Object.assign(unit, { strikeUntil: time + STRIKE_TIME, strikeDirection: { dirX: 1, dirY: 0 }, mode: 'idle', swingAt: undefined });
  assert.equal(heroAttackColumn(unit, time), 2);
  assert.equal(heroAttackColumn(unit, time + STRIKE_TIME * .75), 3);
  assert.equal(heroAttackColumn(unit, unit.strikeUntil), 0);
  unit.aimX = -1;
  const hero = 'hero-guan-yu';
  assert.deepEqual(heroCombatFrame(art, hero, unit, time, true).source, { x: cell.w * 2, y: cell.h * 2 });
  assert.deepEqual(heroCombatFrame(art, hero, unit, unit.strikeUntil, true).source, { x: 0, y: cell.h * 6 });
  unit.hp = 0;
  assert.equal(heroAttackColumn(unit, time), 0);
  const missing: Art = { heroAttacks: { [hero]: { image: marker, directions: { north: 'fixture' } } } };
  assert.equal(heroCombatFrame(missing, hero, unit, unit.strikeUntil, true).source, undefined);
});

test('both modes draw all turns at one destination size and hold the released cel on pause', () => {
  const states = [new BattleState(createBattleFormation(() => .36)), new ChallengeState(() => .36)];
  const view = { width: 390, height: 844, dpr: 1 };
  const layout = battleLayout(view);
  const draws: number[][] = [];
  const ctx = new Proxy({
    drawImage: (image: CanvasImageSource, ...rect: number[]) => { if (image === marker) draws.push(rect); },
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
  }, { get: (target, key) => key in target ? Reflect.get(target, key) : () => {} }) as unknown as CanvasRenderingContext2D;
  for (const state of states) {
    state.action('start');
    for (let i = 0; i < 3; i++) state.advance(.25);
    const hero = state.combat.soldiers.find(unit => unit.hero === 'hero-guan-yu');
    assert.ok(hero);
    const published: Art = { heroAttacks: { 'hero-guan-yu': atlas },
      ...Object.fromEntries(Object.keys(HERO_DIRECTION_FRAMES).map(key => [key, marker])) };
    const scale = .7 * heroAtlasRenderScale('hero-guan-yu');
    const dst = [-cell.footX * scale, -cell.footY * scale, cell.w * scale, cell.h * scale];
    for (const [row, [aimX, aimY]] of vectors.entries()) {
      Object.assign(hero, { targetId: 'fixture', enteredAt: undefined, mode: 'idle', strikeUntil: 0, swingAt: undefined, aimX, aimY });
      draws.length = 0;
      drawField(ctx, published, state, layout, view);
      assert.deepEqual(draws, [[0, row * cell.h, cell.w, cell.h, ...dst]]);
    }
    Object.assign(hero, { strikeUntil: state.elapsed + STRIKE_TIME, strikeDirection: { dirX: 1, dirY: -1 } });
    for (const paused of [false, true]) {
      if (paused) { state.action('pause'); state.advance(.16); }
      draws.length = 0;
      drawField(ctx, published, state, layout, view);
      assert.deepEqual(draws, [[cell.w * 2, cell.h, cell.w, cell.h, ...dst]]);
    }
  }
});

test('skill hits preserve every hero body size in versus and challenge, even with fallback art', () => {
  const modes = [['versus', new BattleState(createBattleFormation(() => .36))],
    ['challenge', new ChallengeState(() => .36)]] as const;
  const view = { width: 390, height: 844, dpr: 1 };
  const layout = battleLayout(view);
  const tracked: readonly HeroSprite[] = [...heroes, 'hero-scientist'];
  type Pose = { x: number; y: number; sx: number; sy: number; tilt: number };
  const identity: Pose = { x: 0, y: 0, sx: 1, sy: 1, tilt: 0 };
  let pose = { ...identity };
  const stack: Pose[] = [];
  const drawn: (Pose & { rect: number[] })[] = [];
  const ctx = new Proxy({
    save() { stack.push({ ...pose }); },
    restore() { pose = stack.pop()!; },
    translate(x: number, y: number) { Object.assign(pose, { x, y }); },
    scale(sx: number, sy: number) { pose.sx *= sx; pose.sy *= sy; },
    rotate(tilt: number) { pose.tilt += tilt; },
    drawImage(image: CanvasImageSource, ...rect: number[]) { if (image === marker) drawn.push({ ...pose, rect }); },
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
  }, { get: (obj, key) => key in obj ? Reflect.get(obj, key) : () => {} }) as unknown as CanvasRenderingContext2D;
  for (const [mode, state] of modes) {
    state.action('start');
    for (let i = 0; i < 3; i++) state.advance(.25);
    const unit = state.combat.soldiers.find(soldier => soldier.team === 'ally' && soldier.hero);
    assert.ok(unit);
    state.combat.soldiers.splice(0, state.combat.soldiers.length, unit);
    const t = state.elapsed;
    for (const hero of tracked) for (const team of ['ally', 'enemy'] as const) {
      const entry = heroAttackAtlases[hero];
      const packed: Art = entry ? { heroAttacks: { [hero]: {
        image: bindAtlas(`assets/battle/hero-attacks/${entry.file}`, marker), directions: entry.directions,
      } } } : { storyBodies: { 1: marker, 2: zombie } };
      const sources: [string, Art][] = [['atlas', packed], ['portrait', { [hero]: marker }]];
      if (hero === 'hero-guan-yu') sources.push(['directional fallback', { 'hero-guan-yu-east': marker }]);
      for (const [source, images] of sources) for (const phase of ['ready', 'windup', 'release', 'recovery']) {
        const label = `${mode} / ${team} / ${hero} / ${source} / ${phase}`;
        Object.assign(unit, { hero, team, targetId: 'fixture', aimX: 1, aimY: 0, enteredAt: undefined,
          mode: phase === 'windup' ? 'windup' : 'idle', swingAt: phase === 'windup' ? t + .03 : undefined,
          strikeUntil: phase === 'release' ? t + STRIKE_TIME : phase === 'recovery' ? t + STRIKE_TIME * .2 : 0,
          strikeDirection: { dirX: 1, dirY: 0 } });
        const paint = () => {
          pose = { ...identity }; drawn.length = 0;
          drawField(ctx, images, state, layout, view);
          assert.equal(stack.length, 0, label);
          assert.equal(drawn.length, 1, label);
          const result = drawn[0];
          assert.equal(result.sx, result.sy, `${label}: nonuniform Canvas scale`);
          return result;
        };
        state.combat.impacts.length = 0;
        const base = paint();
        for (const [kind, style] of [['melee', 'jade'], ['wave', 'thunder']] as const) {
          state.combat.impacts.push({ kind, style, x: unit.x, y: unit.y, at: state.debrisTime,
            team: team === 'ally' ? 'enemy' : 'ally', target: 'soldier', targetId: unit.id, damage: 1, direction: { dirX: .6, dirY: .8 } });
          const received = paint();
          assert.deepEqual(received.rect, base.rect, `${label}: geometry/animation frame changed on ${kind} hit`);
          assert.equal(received.sx, base.sx, `${label}: hero grew or shrank on ${kind} hit`);
          assert.ok(received.x > base.x && received.y > base.y, `${label}: ${kind} recoil was lost`);
          assert.notEqual(received.tilt, base.tilt, `${label}: ${kind} tilt was lost`);
          state.combat.impacts.length = 0;
        }
      }
    }
  }
});

test('the recruited doctor uses the first form; the two story sheets keep distinct art and all eight planted feet', async () => {
  // These are logical form slots, not the legacy filenames' numerical suffixes.
  const images: Art = { storyBodies: { 1: marker, 2: zombie } };
  const bytes = (path: string) => readFile(new URL(`../${path}`, import.meta.url));
  const [doctorPng, zombieWebp] = await Promise.all([bytes(PORTAL_ART.first), bytes(PORTAL_ART.second)]);
  assert.equal(doctorPng.toString('ascii', 12, 16), 'IHDR');
  assert.deepEqual([doctorPng.readUInt32BE(16), doctorPng.readUInt32BE(20)], [640, 448]);
  assert.equal(zombieWebp.toString('ascii', 8, 16), 'WEBPVP8L');
  assert.equal(zombieWebp[20], 0x2f);
  const packed = zombieWebp.readUInt32LE(21);
  assert.deepEqual([(packed & 0x3fff) + 1, ((packed >>> 14) & 0x3fff) + 1], [640, 448]);

  const unit = soldier();
  for (const battle of [false, true]) assert.equal(heroCombatFrame(images, 'hero-scientist', unit, 10, battle).image, marker);
  for (const [row, facing] of SCIENTIST_DIRECTIONS.entries()) for (const form of [1, 2] as const) {
    const frame = scientistFacingFrame(images, form, facing)!;
    const label = `form ${form} / ${facing}`;
    assert.equal(frame.image, form === 1 ? marker : zombie, label);
    assert.deepEqual(frame.source, { x: row % 4 * 160, y: Math.floor(row / 4) * 224 }, label);
    assert.deepEqual([frame.w, frame.h, frame.footX, frame.footY, frame.topY], [160, 224, 80, 220, 4], label);
    assert.ok(Math.abs((frame.footY - frame.topY) * frame.scale - 120) < 1e-9, label);
  }

  const state = new BattleState(createBattleFormation(() => .36));
  state.action('start');
  for (let i = 0; i < 3; i++) state.advance(.25);
  const actor = state.combat.soldiers.find(soldier => !!soldier.hero)!;
  assert.ok(actor);
  state.combat.soldiers.splice(0, state.combat.soldiers.length, actor);
  Object.assign(actor, { hero: 'hero-scientist', team: 'enemy', x: 360, y: 800, entry: undefined });
  const view = { width: 390, height: 844, dpr: 1 };
  const layout = battleLayout(view);
  const draws: { image: CanvasImageSource; dest: number[] }[] = [];
  const canvas = new Proxy({
    drawImage(image: CanvasImageSource, ...rect: number[]) { if (image === marker || image === zombie) draws.push({ image, dest: rect.slice(-4) }); },
    createLinearGradient: () => ({ addColorStop() {} }),
  }, { get: (obj, key) => key in obj ? Reflect.get(obj, key) : () => {} }) as unknown as CanvasRenderingContext2D;
  for (const form of [1, 2] as const) {
    actor.storyBossForm = form;
    draws.length = 0;
    drawField(canvas, images, state, layout, view);
    assert.equal(draws.length, 1);
    assert.equal(draws[0].image, form === 1 ? marker : zombie);
    const [x, y, w, h] = draws[0].dest;
    const k = 168 / 216; // Stage bosses use twice the 84-unit recruited body height.
    for (const [got, expected] of [[x, -80 * k], [y, -220 * k], [w, 160 * k], [h, 224 * k]]) {
      assert.ok(Math.abs(got - expected) < 1e-9, `form ${form}: planted footprint or size moved`);
    }
  }
});

test('nine heroes retain their mother-sheet proportions between fallbacks, idle and attack poses', () => {
  const unit = soldier();
  const time = 10;
  const directionalArt: Art = { ...art, ...Object.fromEntries(Object.keys(HERO_DIRECTION_FRAMES).map(key => [key, marker])) };
  const targets: number[] = [];
  for (const hero of heroes) {
    const marks = HERO_SOURCE_BODY[hero]!;
    const target = heroSourceEyeHeight(hero)!;
    targets.push(target);
    const bodySize = ({ footY, scale, source }: ReturnType<typeof heroCombatFrame>) => {
      const eyes = source ? marks.attackEyeY : marks.fallbackEyeY;
      assert.ok(Math.abs((footY - eyes) * scale - target) < 1e-9, hero);
    };
    bodySize(heroFrame({}, hero));
    // Without the directional Guan Yu cuts available, this also tests the actual
    // generic portrait fallback during preparation and after combat.
    bodySize(heroCombatFrame(art, hero, unit, time, false));
    for (const [dx, dy] of vectors) {
      Object.assign(unit, { targetId: 'target', aimX: dx, aimY: dy, mode: 'idle', strikeUntil: 0 });
      bodySize(heroCombatFrame(directionalArt, hero, unit, time, true));
      Object.assign(unit, { mode: 'windup', swingAt: time + .04 });
      bodySize(heroCombatFrame(directionalArt, hero, unit, time, true));
      Object.assign(unit, { mode: 'idle', swingAt: undefined, strikeUntil: time + STRIKE_TIME, strikeDirection: { dirX: dx, dirY: dy } });
      bodySize(heroCombatFrame(directionalArt, hero, unit, time, true));
      bodySize(heroCombatFrame(directionalArt, hero, unit, time + STRIKE_TIME * .75, true));
    }
  }
  assert.ok(new Set(targets).size > 1, 'do not rescale every crown or body to an identical box');
});

test('the three requested adjustments are isotropic and relative to the last mother-sheet calibration', async () => {
  const { sourceBodyCalibration: { sourcePixelScale } } = JSON.parse(await readFile(
    new URL('../assets/battle/hero-metrics.json', import.meta.url), 'utf8'));
  const edits: Partial<Record<HeroSprite, number>> = { 'hero-zhou-yu': 1.1, 'hero-lu-bu': 1.1, 'hero-guan-yu': .95 };
  for (const hero of heroes) {
    const marks = HERO_SOURCE_BODY[hero]!;
    const previous = (marks.referenceSoleY - marks.referenceEyesY) * sourcePixelScale;
    const requested = edits[hero] ?? 1;
    assert.ok(Math.abs(heroAtlasRenderScale(hero) * (cell.footY - marks.attackEyeY) / previous - requested) < 1e-9, hero);
    const portrait = heroFrame({}, hero);
    assert.ok(Math.abs(portrait.scale * (portrait.footY - marks.fallbackEyeY) / previous - requested) < 1e-9, hero);
  }
});

test('source body landmarks are tied to the atlas and fallback art they were measured on', async () => {
  for (const hero of heroes) {
    const marks = HERO_SOURCE_BODY[hero]!;
    assert.ok(marks.referenceEyesY < marks.referenceSoleY);
    assert.ok(marks.referenceEyesY >= marks.referenceFrontBox[1] && marks.referenceSoleY <= marks.referenceFrontBox[3]);
    const path = heroAttackAtlases[hero]!.file;
    for (const [asset, hash] of [
      [`hero-attacks/${path}`, marks.attackSha256], [`hero-portraits-current/${hero}.png`, marks.fallbackSha256],
    ]) {
      const bytes = await readFile(new URL(`../assets/battle/${asset}`, import.meta.url));
      assert.equal(createHash('sha256').update(bytes).digest('hex'), hash, `${hero}: remeasure size if the source art changes`);
    }
  }
});

test('published character atlases have valid cels, file dimensions and VFX job provenance', async () => {
  assert.deepEqual(HERO_ATTACK_IMAGES.map(([hero]) => hero).sort(), [...heroes].sort());
  for (const [hero, path] of HERO_ATTACK_IMAGES) {
    assert.ok(heroes.includes(hero));
    const directions = Object.entries(heroAttackAtlases[hero]!.directions);
    assert.deepEqual(directions.map(([direction]) => direction).sort(), [...HERO_ATTACK_DIRECTIONS].sort(), hero);
    for (const [direction, id] of directions) {
      assert.ok(HERO_ATTACK_DIRECTIONS.some(value => value === direction));
      assert.match(id, /^[a-f0-9]{32}$/);
    }
    const source = `assets/battle/hero-attacks/${heroAttackAtlases[hero]!.file}`;
    assert.equal(path, runtimeAtlas(source));
    const png = await readFile(new URL(`../${source}`, import.meta.url));
    assert.equal(png.readUInt32BE(16), cell.w * cell.columns);
    assert.equal(png.readUInt32BE(20), cell.h * HERO_ATTACK_DIRECTIONS.length);
    assert.ok(png.includes('tRNS') || png[25] === 6, 'transparent PNG');
  }
});
