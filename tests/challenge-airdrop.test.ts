import assert from 'node:assert/strict';
import test from 'node:test';
import { ChallengeCombat } from '../src/challenge/combat.ts';
import { ChallengeState } from '../src/challenge/state.ts';
import { StoryCombat, LAB_EPISODE, BRAWLER_EPISODE, DEMON_LUBU_EPISODE } from '../src/story/episode.ts';
import { troopVisuallyWalking } from '../src/battle/combat/troop-presentation.ts';
import { damageAfterDefense } from '../src/battle/combat/damage.ts';
import { drawAirdropBalloon } from '../src/battle/challenge-airdrop-fx.ts';
import type { Damage, Soldier } from '../src/battle/combat/model.ts';

const stepTo = (combat: ChallengeCombat, t: number) => { while (combat.elapsed < t && !combat.result) combat.step(); };

test('challenge waves descend without walking and land at varied depths; lanterns follow the same route', () => {
  const combat = new ChallengeCombat([], () => .5);
  stepTo(combat, 3.1);
  const drops = combat.soldiers.filter(u => u.team === 'enemy' && u.entry?.airdrop);
  assert.ok(drops.length >= 5);
  assert.ok(drops.some(u => u.airborne));
  assert.ok(drops.some(u => !u.airborne));
  assert.ok(new Set(drops.map(u => u.entry!.destination.y)).size >= 4);
  const target = drops.find(u => !u.airborne)!;
  const drop = target.entry!.airdrop!;
  assert.ok(target.y > target.entry!.startY && target.y < target.entry!.destination.y);
  assert.equal(troopVisuallyWalking(target, combat.elapsed), false);
  assert.equal(target.walkDistance ?? 0, 0);
  assert.equal(damageAfterDefense({ target, amount: 10, kind: 'melee' } as Damage, combat.elapsed), 0);
  const destination = { ...target.entry!.destination };
  stepTo(combat, drop.startedAt + drop.duration);
  assert.equal(target.entry, undefined);
  assert.ok(target.airdropLandedAt !== undefined);
  assert.ok(Math.abs(target.y - destination.y) < 1);
  assert.ok(Math.abs(target.x - destination.x) < 1);
  assert.ok(damageAfterDefense({ target, amount: 10, kind: 'melee' } as Damage, combat.elapsed) > 0);
});

test('airdrop movement and landing pop use paused combat time', () => {
  const state = new ChallengeState(() => .5);
  state.action('start');
  for (let i = 0; i < 12; i++) state.advance(.25);
  const target = state.combat.soldiers.find(u => u.team === 'enemy' && u.entry?.airdrop)!;
  assert.ok(target);
  const before = [target.x, target.y, state.combat.elapsed];
  state.action('pause'); for (let i = 0; i < 20; i++) state.advance(.25);
  assert.deepEqual([target.x, target.y, state.combat.elapsed], before);
  state.action('resume'); state.advance(.25);
  assert.ok(target.y > before[1]);
});

test('chapter-three soldiers descend by balloon; earlier story entrances remain unchanged', () => {
  for (const episode of [LAB_EPISODE, BRAWLER_EPISODE, DEMON_LUBU_EPISODE]) {
    const combat = new StoryCombat([], () => .5, false, episode, []);
    stepTo(combat, 2);
    const enemies = combat.soldiers.filter(u => u.team === 'enemy' && u.entry);
    assert.ok(enemies.length > 0, episode.id);
    assert.ok(enemies.every(u => !!u.entry?.airdrop === (episode.id === 'demon-lubu')), episode.id);
    if (episode.id !== 'demon-lubu') continue;
    const ground = enemies.find(u => !u.airborne)!;
    assert.ok(ground);
    assert.equal(troopVisuallyWalking(ground, combat.elapsed), false);
    const landing = ground.entry!.airdrop!;
    stepTo(combat, landing.startedAt + landing.duration);
    assert.equal(ground.entry, undefined);
    assert.ok(ground.airdropLandedAt !== undefined);
  }
});

test('only ground airdrop soldiers draw a balloon, then a short pop after landing', () => {
  let ellipses = 0, strokes = 0;
  const ctx = new Proxy({}, { get: (_, key) => {
    if (key === 'ellipse') return () => { ellipses++; };
    if (key === 'stroke') return () => { strokes++; };
    return () => {};
  } }) as CanvasRenderingContext2D;
  const soldier = { hp: 1, airborne: false, entry: { airdrop: {} } } as unknown as Soldier;
  drawAirdropBalloon(ctx, soldier, 200, 300, 60, 1);
  assert.equal(ellipses, 2); assert.ok(strokes > 0);
  ellipses = 0; strokes = 0; soldier.airborne = true;
  drawAirdropBalloon(ctx, soldier, 200, 300, 60, 1);
  assert.equal(ellipses, 0); assert.equal(strokes, 0);
  soldier.airborne = false; soldier.entry = undefined; soldier.airdropLandedAt = 2;
  drawAirdropBalloon(ctx, soldier, 200, 300, 60, 2.1);
  assert.equal(ellipses, 0); assert.equal(strokes, 8);
  strokes = 0; drawAirdropBalloon(ctx, soldier, 200, 300, 60, 2.4);
  assert.equal(strokes, 0);
});


test('challenge airdrop balloon stays overhead with a straight, taut tether', () => {
  const unit = { hp: 1, airborne: false, entry: { airdrop: {} } } as unknown as Soldier;
  for (const bodyHeight of [32, 60, 100]) {
    const paths: { op: string; args: number[] }[] = [];
    const ctx = new Proxy({}, { get: (_, key) => (...args: number[]) => {
      if (['moveTo', 'lineTo', 'quadraticCurveTo', 'bezierCurveTo', 'ellipse'].includes(String(key)))
        paths.push({ op: String(key), args });
    } }) as CanvasRenderingContext2D;
    const x = 200, footY = 300;
    drawAirdropBalloon(ctx, unit, x, footY, bodyHeight, 1);
    const balloon = paths.find(p => p.op === 'ellipse')!;
    const tetherStart = paths.find(p => p.op === 'moveTo')!;
    const tetherEnd = paths.find(p => p.op === 'lineTo')!;
    assert.equal(balloon.args[0], x);
    assert.equal(tetherStart.args[0], x);
    assert.equal(tetherEnd.args[0], x);
    assert.equal(tetherEnd.args[1], balloon.args[1] + 27);
    assert.deepEqual(balloon.args.slice(2, 4), [18.9, 23.4]);
    assert.ok(tetherEnd.args[1] < tetherStart.args[1]);
    assert.equal(paths.some(p => p.op === 'quadraticCurveTo' || p.op === 'bezierCurveTo'), false);
  }
});
