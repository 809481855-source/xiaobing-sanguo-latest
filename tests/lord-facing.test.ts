import assert from 'node:assert/strict';
import test from 'node:test';
import { LORD_PORTRAITS, LORDS } from '../src/battle/catalog.ts';
import type { LordPortrait } from '../src/battle/catalog.ts';
import type { Art } from '../src/battle/art.ts';
import { ARENA, CART_CANNONS } from '../src/battle/combat/config.ts';
import { CombatSimulation } from '../src/battle/combat/simulation.ts';
import { facingToward } from '../src/battle/directional-actor.ts';
import { drawField } from '../src/battle/field.ts';
import { battleLayout } from '../src/battle/layout.ts';
import { lordPose } from '../src/battle/lord-pose.ts';
import { BattleState } from '../src/battle/state.ts';
import { ChallengeCombat } from '../src/challenge/combat.ts';
import { ChallengeState } from '../src/challenge/state.ts';
import { BATTLE_IMAGES } from '../src/resources.ts';
import { BATTLE_FORMATION } from './fixtures/battle.ts';

const sectors = [
  [1, 0, 'east', 'north-east', 'south-east'], [1, 1, 'south-east', 'north-east', 'south-east'],
  [0, 1, 'south', 'north', 'front'], [-1, 1, 'south-west', 'north-west', 'south-west'],
  [-1, 0, 'west', 'north-west', 'south-west'], [-1, -1, 'north-west', 'north-west', 'south-west'],
  [0, -1, 'north', 'north', 'front'], [1, -1, 'north-east', 'north-east', 'south-east'],
] as const;

test('all aim sectors use the rear trio for allies and front trio for enemies, including the flanks', () => {
  const origin = { x: 200, y: 400 };
  const flash = { x: 200, y: 400, dirX: 0, dirY: 1, at: 1 };
  const cannon = { stats: CART_CANNONS.ally, readyAt: 2, muzzleIndex: 0, flash };
  for (const [x, y, direction, ally, enemy] of sectors) {
    const target = { x: origin.x + x * 80, y: origin.y + y * 80 };
    assert.equal(facingToward(origin, target), direction);
    for (const team of ['ally', 'enemy'] as const) {
      const angle = team === 'ally' ? ally : enemy;
      const expected = angle === 'front' ? 'lord-player' : `lord-player-${angle}`;
      const released = lordPose(origin, team, 'running', { ...cannon, shotTarget: target }, undefined, 1);
      const aimed = lordPose(origin, team, 'running', { ...cannon, aim: { targetId: 'target', fireAt: 2 } }, target, 1.99);
      for (const pose of [released, aimed]) {
        assert.equal(pose.sprite, expected);
        assert.equal(Math.sign(pose.dx), x);
        assert.equal(Math.sign(pose.dy), y);
        assert.ok(Math.abs(pose.dx) <= 9 && Math.abs(pose.dy) <= 5);
      }
    }
  }
  assert.equal(facingToward(origin), 'idle');
  assert.equal(facingToward(origin, origin), 'idle');
  assert.equal(facingToward(origin, { x: origin.x + 100, y: origin.y + 40 }), 'east');
  assert.equal(facingToward(origin, { x: origin.x + 100, y: origin.y + 43 }), 'south-east');
  const aimed = { ...cannon, aim: { targetId: 'target', fireAt: 2 } };
  assert.equal(lordPose(origin, 'ally', 'running', aimed, { x: 225, y: 100 }, 1.99).sprite, 'lord-player-north');
  assert.equal(lordPose(origin, 'enemy', 'running', aimed, { x: 275, y: 900 }, 1.99).sprite, 'lord-player-south-east');
});

test('all nine portrait frames still ship, including the reserved profiles', () => {
  assert.equal(Object.keys(LORD_PORTRAITS).length, 9);
  const files = new Map(BATTLE_IMAGES);
  for (const key of Object.keys(LORD_PORTRAITS) as LordPortrait[]) {
    assert.equal(files.get(key), `assets/battle/${LORD_PORTRAITS[key].file}`);
  }
});

for (const team of ['ally', 'enemy'] as const) test(`${team} portrait and shadow step toward the target on the field and return to center`, () => {
  const lord = LORDS[team];
  const targetPos = { x: lord.x + 280, y: team === 'ally' ? ARENA.bottom : ARENA.top };
  const right = team === 'ally' ? 'lord-player-north-east' : 'lord-player-south-east';
  const center = team === 'ally' ? 'lord-player-north' : 'lord-player';
  const state = new BattleState({ ...BATTLE_FORMATION, deploymentTime: 0, generalInterval: undefined, command: undefined,
    soldiers: [{ id: 'east-target', team: team === 'ally' ? 'enemy' : 'ally', troop: 'guard', ...targetPos, maxHp: 1000 }],
  }, () => () => .5);
  state.action('start');
  state.combat.step();
  const cannon = state.combat.carts[team].cannon!;
  const target = state.combat.soldiers[0];
  assert.equal(cannon.aim?.targetId, target.id);
  const fireAt = cannon.aim!.fireAt;
  // Keep this fixture east of the platform while driving a real cannon release.
  Object.assign(target, targetPos);
  const keys = [...Object.keys(LORD_PORTRAITS), lord.shadow];
  const art = Object.fromEntries(keys.map(key => [key, { key }])) as unknown as Art;
  const strokes: { key: string; anchor: number[]; rect: number[] }[] = [];
  let anchor: number[] = [];
  const ctx = new Proxy({
    translate: (...pos: number[]) => { anchor = pos; },
    drawImage: (image: { key: string }, ...rect: number[]) => strokes.push({ key: image.key, anchor, rect }),
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
  }, { get: (object, key) => key in object ? Reflect.get(object, key) : () => {} }) as unknown as CanvasRenderingContext2D;
  const view = { width: 720, height: 1600, dpr: 1 };
  const draw = (elapsed: number, key: string, x: number, y: number) => {
    strokes.length = 0;
    drawField(ctx, art, { combat: state.combat, phase: 'running', elapsed, debrisTime: elapsed, compactEffects: false }, battleLayout(view), view, 0);
    const portraitIndex = strokes.findIndex(({ key: name, anchor }) => name === key && Math.abs(anchor[1] - lord.y - lord.renderYOffset) <= 5);
    assert.ok(portraitIndex > 0);
    const portrait = strokes[portraitIndex], shadow = strokes[portraitIndex - 1];
    assert.ok(Math.abs(portrait.anchor[0] - x) < 1e-9);
    assert.equal(shadow.key, lord.shadow);
    assert.ok(Math.abs(shadow.rect[0] + shadow.rect[2] / 2 - x) < 1e-9);
    assert.ok(Math.abs(portrait.anchor[1] - y - lord.renderYOffset) < 1e-9);
    assert.ok(Math.abs(shadow.rect[1] + shadow.rect[3] / 2 - y - lord.renderYOffset) < 1e-9);
  };
  const stepFrom = ({ x, y }: { x: number; y: number }, progress: number) => {
    const distance = Math.hypot(x - lord.x, y - lord.y);
    return [lord.x + (x - lord.x) / distance * 9 * progress, lord.y + (y - lord.y) / distance * 5 * progress] as const;
  };
  draw(fireAt - cannon.stats.windup, right, lord.x, lord.y);
  draw(fireAt - .02, right, ...stepFrom(targetPos, 1));
  while (state.elapsed < fireAt) { Object.assign(target, targetPos); state.combat.step(); }
  assert.equal(cannon.aim, undefined);
  const releasedAt = { x: target.x, y: target.y };
  assert.deepEqual(cannon.shotTarget, releasedAt);
  target.x = lord.x - 220;
  draw(cannon.flash!.at, right, ...stepFrom(releasedAt, 1));
  draw(cannon.flash!.at + .38, right, ...stepFrom(releasedAt, .5));
  draw(cannon.flash!.at + .61, center, lord.x, lord.y);
  assert.deepEqual({ x: state.combat.carts[team].x, y: state.combat.carts[team].y }, { x: BATTLE_FORMATION.carts[team].x, y: BATTLE_FORMATION.carts[team].y });
});

test('versus and challenge both capture the actual enemy location on a real shared cart shot', () => {
  const versus = new CombatSimulation(BATTLE_FORMATION, () => .5);
  const challenge = new ChallengeCombat(BATTLE_FORMATION.soldiers.filter(unit => unit.team === 'ally'), () => .5);
  for (const combat of [versus, challenge]) {
    // Isolate the cannon: piercing hero skills can clear the path before troops reach it.
    for (let i = 0; i < 2400 && !combat.carts.ally.cannon!.flash && !combat.result; i++) {
      for (const unit of combat.soldiers) if (unit.hero || unit.team === 'ally') unit.readyAt = Infinity;
      combat.step();
    }
    const cannon = combat.carts.ally.cannon!;
    const shot = combat.projectiles.find(projectile => projectile.team === 'ally' && projectile.kind === 'shell');
    const target = combat.soldiers.find(unit => unit.id === shot?.targetId);
    assert.ok(target, 'a real opposing soldier was targeted');
    assert.deepEqual(cannon.shotTarget, { x: target.x, y: target.y });
  }
});

test('versus and challenge turn the allied lord away at start, freeze the pose on pause, and face forward after defeat', () => {
  const art = Object.fromEntries(Object.keys(LORD_PORTRAITS).map(key => [key, { key }])) as unknown as Art;
  const view = { width: 390, height: 844, dpr: 1 };
  const layout = battleLayout(view);
  const portraits: string[] = [];
  let anchorY = 0;
  const ctx = new Proxy({
    translate: (_x: number, y: number) => { anchorY = y; },
    drawImage: ({ key }: { key: string }) => { if (anchorY > 1200) portraits.push(key); },
    createLinearGradient: () => ({ addColorStop() {} }),
  }, { get: (target, key) => key in target ? Reflect.get(target, key) : () => {} }) as unknown as CanvasRenderingContext2D;
  for (const state of [new BattleState(BATTLE_FORMATION), new ChallengeState(() => .5)]) {
    const draw = () => {
      portraits.length = 0;
      drawField(ctx, art, state, layout, view);
      assert.equal(portraits.length, 1);
      return portraits[0];
    };
    assert.equal(draw(), 'lord-player');
    state.action('start');
    assert.equal(draw(), 'lord-player-north');
    state.action('pause');
    assert.equal(draw(), 'lord-player-north');
    state.action('resume');
    state.combat.carts.ally.hp = 0;
    for (let i = 0; i < 4 && !state.combat.result; i++) state.advance(.25);
    assert.equal(state.phase, 'lost');
    assert.equal(draw(), 'lord-player');
  }
});

test('intermission phases use full front while pauses and tactics preserve each side’s combat angles', () => {
  const anchor = { x: 200, y: 400 };
  const cannon = { stats: CART_CANNONS.ally, readyAt: 0, muzzleIndex: 0, aim: { targetId: 'below', fireAt: 1 } };
  const target = { x: 125, y: 700 };
  for (const team of ['ally', 'enemy'] as const) {
    for (const phase of ['ready', 'arranging', 'won', 'lost', 'draw'] as const) {
      assert.deepEqual(lordPose(anchor, team, phase, cannon, target, .95), { sprite: 'lord-player', dx: 0, dy: 0 });
    }
    for (const phase of ['running', 'paused', 'tactics'] as const) {
      assert.equal(lordPose(anchor, team, phase, cannon, target, .95).sprite,
        team === 'ally' ? 'lord-player-north-west' : 'lord-player-south-west');
      assert.equal(lordPose(anchor, team, phase, undefined, undefined, 60).sprite,
        team === 'ally' ? 'lord-player-north' : 'lord-player');
    }
  }
});
