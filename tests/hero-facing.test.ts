import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import type { Art } from '../src/battle/art.ts';
import { HERO_DIRECTION_FRAMES } from '../src/battle/catalog.ts';
import { createBattleFormation } from '../src/battle/combat/formation.ts';
import type { Formation } from '../src/battle/combat/model.ts';
import { CombatSimulation } from '../src/battle/combat/simulation.ts';
import { drawField } from '../src/battle/field.ts';
import { GUAN_YU_HEAD_Y, HERO_BODY_HEIGHT, HERO_ATLAS_SCALE, heroAtlasRenderScale } from '../src/battle/hero-attack-atlas.ts';
import { heroBattleFacing, heroFrame } from '../src/battle/hero-sprite.ts';
import { battleLayout } from '../src/battle/layout.ts';
import { BattleState } from '../src/battle/state.ts';
import { ChallengeState } from '../src/challenge/state.ts';
import { BATTLE_IMAGES } from '../src/resources.ts';

const art = Object.fromEntries(Object.keys(HERO_DIRECTION_FRAMES).map(key => [key, { key }])) as unknown as Art;

test('the eight exported Guan Yu angles are packaged as equal transparent canvases with one foot anchor', async () => {
  assert.equal(Object.keys(HERO_DIRECTION_FRAMES).length, 8);
  const packaged = new Map(BATTLE_IMAGES);
  for (const [key, frame] of Object.entries(HERO_DIRECTION_FRAMES)) {
    const path = `assets/battle/${frame.file}`;
    assert.equal(packaged.get(key as keyof typeof HERO_DIRECTION_FRAMES), path);
    const data = await readFile(new URL(`../${path}`, import.meta.url));
    assert.equal(data.readUInt32BE(16), frame.w);
    assert.equal(data.readUInt32BE(20), frame.h);
    assert.equal(data[25], 6, 'PNG color type RGBA');
    assert.deepEqual([frame.w, frame.h, frame.footX, frame.footY], [256, 256, 128, 248]);
    assert.ok(frame.topY < frame.footY);
  }
  const portrait = heroFrame(art, 'hero-guan-yu');
  assert.equal(portrait.image, art['hero-guan-yu-south']);
  assert.equal(portrait.legacy, false);
  assert.equal(heroFrame({}, 'hero-guan-yu', 'north').legacy, false);
  assert.equal(heroFrame(art, 'hero-zhang-fei', 'north').legacy, false);
});

function encounter() {
  const setup: Formation = { ...createBattleFormation(() => .36), deploymentTime: 0, generalInterval: undefined, command: undefined,
    soldiers: [
      { id: 'guan-yu', team: 'ally', troop: 'lancer', hero: 'hero-guan-yu', x: 360, y: 800 },
      { id: 'target', team: 'enemy', troop: 'guard', maxHp: 1000, x: 360, y: 732 },
    ],
  };
  const sim = new CombatSimulation(setup, () => .5);
  const [hero, enemy] = sim.soldiers;
  enemy.readyAt = Infinity;
  return { sim, hero, enemy };
}

test('Guan Yu reads all directions from the shared combat targeting without moving his slot', () => {
  const { sim, hero, enemy } = encounter();
  const position = { x: hero.x, y: hero.y };
  const directions = [
    [0, -68, 'north'], [48, -48, 'north-east'], [68, 0, 'east'], [48, 48, 'south-east'],
    [0, 68, 'south'], [-48, 48, 'south-west'], [-68, 0, 'west'], [-48, -48, 'north-west'],
  ] as const;
  hero.readyAt = Infinity;
  assert.equal(heroBattleFacing(hero, 0), 'north');
  for (const [dx, dy, facing] of directions) {
    Object.assign(enemy, { x: hero.x + dx, y: hero.y + dy });
    sim.step();
    assert.equal(hero.targetId, enemy.id);
    assert.equal(heroBattleFacing(hero, sim.elapsed), facing);
    assert.equal(heroFrame(art, hero.hero!, facing).image, art[`hero-guan-yu-${facing}`]);
    assert.deepEqual({ x: hero.x, y: hero.y }, position);
  }
});

test('the released directional strike keeps its pose while the next aim changes', () => {
  const { sim, hero, enemy } = encounter();
  enemy.x = hero.x + 68;
  enemy.y = hero.y;
  for (let i = 0; i < 40 && !hero.strikeDirection; i++) sim.step();
  assert.ok(hero.strikeDirection);
  assert.equal(heroBattleFacing(hero, sim.elapsed), 'east');
  enemy.x = hero.x - 68;
  enemy.y = hero.y;
  sim.step();
  assert.ok(hero.aimX < 0, 'simulation can track a new direction during recovery');
  assert.equal(heroBattleFacing(hero, sim.elapsed), 'east');
  while (sim.elapsed < hero.strikeUntil) sim.step();
  assert.equal(heroBattleFacing(hero, sim.elapsed), 'west');
  hero.targetId = undefined;
  assert.equal(heroBattleFacing(hero, sim.elapsed), 'north');
});

test('challenge and versus render the supplied rear angle at Guan Yu’s automatic deployment', () => {
  const states = [new BattleState(createBattleFormation(() => .36)), new ChallengeState(() => .36)];
  const view = { width: 390, height: 844, dpr: 1 };
  const layout = battleLayout(view);
  let anchor: number[] = [];
  const calls: { key: string; anchor: number[]; rect: number[] }[] = [];
  const ctx = new Proxy({
    translate: (...xy: number[]) => { anchor = xy; },
    drawImage: ({ key }: { key: string }, ...rect: number[]) => calls.push({ key, anchor, rect }),
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
  }, { get: (target, key) => key in target ? Reflect.get(target, key) : () => {} }) as unknown as CanvasRenderingContext2D;
  for (const state of states) {
    state.action('start');
    for (const dt of [.25, .25, .20]) state.advance(dt); // Midway through the initial rear-facing pose.
    const hero = state.combat.soldiers.find(unit => unit.hero === 'hero-guan-yu');
    assert.ok(hero);
    for (const phase of ['running', 'paused'] as const) {
      if (phase === 'paused') state.action('pause');
      calls.length = 0;
      drawField(ctx, art, state, layout, view);
      const scale = .7 * (HERO_BODY_HEIGHT / (248 - GUAN_YU_HEAD_Y['hero-guan-yu-north'])) * (heroAtlasRenderScale('hero-guan-yu') / HERO_ATLAS_SCALE);
      assert.equal(calls.length, 1);
      const [call] = calls;
      assert.equal(call.key, 'hero-guan-yu-north');
      assert.deepEqual(call.anchor, [hero.x, hero.y]);
      const expectedRect = [-128 * scale, -248 * scale, 256 * scale, 256 * scale];
      assert.equal(call.rect.length, expectedRect.length);
      for (const [i, expected] of expectedRect.entries()) {
        assert.ok(Math.abs(call.rect[i] - expected) < 1e-9, `rect[${i}]: ${call.rect[i]} vs ${expected}`);
      }
    }
  }
});
