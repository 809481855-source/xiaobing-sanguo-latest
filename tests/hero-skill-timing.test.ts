import assert from 'node:assert/strict';
import test from 'node:test';
import { COMBAT_STEP } from '../src/battle/combat/config.ts';
import { BattleRoster } from '../src/battle/combat/roster.ts';
import { collectAttacks } from '../src/battle/combat/weapons.ts';
import { HERO_SKILL_COOLDOWNS, HERO_SKILL_RELEASE_GAP } from '../src/battle/combat/hero-skill-timing.ts';
import { THUNDER_CHANNEL } from '../src/battle/combat/hero-skill-rules.ts';
import type { HeroSprite, Team } from '../src/battle/catalog.ts';
import type { SoldierSpawn } from '../src/battle/combat/model.ts';
import { BATTLE_FORMATION } from './fixtures/battle.ts';

const heroes: HeroSprite[] = ['hero-liu-bei', 'hero-cao-cao', 'hero-guan-yu', 'hero-lu-bu',
  'hero-zhuge-liang', 'hero-sima-yi', 'hero-diao-chan', 'hero-zhou-yu'];
const makeRoster = (names: HeroSprite[]) => {
  const soldiers: SoldierSpawn[] = names.map((hero, index) => ({ id: `hero-${index}`, hero,
    team: (index % 2 ? 'enemy' : 'ally') as Team, troop: 'guard', x: 360, y: index % 2 ? 700 : 800, maxHp: 100000 }));
  return new BattleRoster({ carts: { ally: { ...BATTLE_FORMATION.carts.ally, cannon: undefined },
    enemy: { ...BATTLE_FORMATION.carts.enemy, cannon: undefined } }, soldiers }, () => .5);
};

test('both teams share staggered releases without starving heroes under sustained contention', () => {
  const board = makeRoster(heroes);
  const shots: number[] = [];
  const counts = new Map<string, number>();
  const projectiles: Parameters<typeof collectAttacks>[2] = [];
  const swings: Parameters<typeof collectAttacks>[3] = [];
  const misses: Parameters<typeof collectAttacks>[4] = [];
  for (let tick = 1; tick <= 360; tick++) {
    const time = tick * COMBAT_STEP;
    const orders = board.soldiers.map((unit, i) => ({ unit, target: board.soldiers[i % 2 ? 0 : 1] }));
    const cues: Parameters<typeof collectAttacks>[7] = [];
    collectAttacks(board, orders, projectiles, swings, misses, time, undefined, cues);
    for (const cue of cues.filter(c => c.kind === 'muzzle' && c.jadeStage !== 'small')) {
      shots.push(time);
      counts.set(cue.style, (counts.get(cue.style) ?? 0) + 1);
    }
  }
  assert.equal(counts.size, heroes.length);
  for (const count of counts.values()) assert.ok(count >= 3, `only ${count} releases`);
  for (let i = 1; i < shots.length; i++) {
    assert.ok(shots[i] - shots[i - 1] + 1e-8 >= HERO_SKILL_RELEASE_GAP);
    assert.ok(shots[i] - shots[i - 1] < .35, 'an active crowd should not leave a long gap');
  }
});

test('an isolated hero can release promptly and uses a short personal cooldown', () => {
  const board = makeRoster(['hero-liu-bei', 'hero-cao-cao']);
  const [unit, target] = board.soldiers;
  const times: number[] = [];
  const projectiles: Parameters<typeof collectAttacks>[2] = [];
  for (let tick = 1; tick <= 120; tick++) {
    const time = tick * COMBAT_STEP;
    const cues: Parameters<typeof collectAttacks>[7] = [];
    collectAttacks(board, [{ unit, target }], projectiles, [], [], time, undefined, cues);
    if (cues.some(c => c.kind === 'muzzle')) times.push(time);
  }
  assert.ok(times.length >= 4);
  assert.ok(times[0] < .25);
  for (let i = 1; i < times.length; i++) {
    assert.ok(times[i] - times[i - 1] >= HERO_SKILL_COOLDOWNS['hero-liu-bei']);
    assert.ok(times[i] - times[i - 1] < .60);
  }
});

test('Zhang Fei keeps his continuous channel and its existing cooldown', () => {
  const board = makeRoster(['hero-zhang-fei', 'hero-cao-cao']);
  const [unit, target] = board.soldiers;
  for (let tick = 1; tick <= 60 && !unit.thunderCast; tick++)
    collectAttacks(board, [{ unit, target }], [], [], [], tick * COMBAT_STEP);
  assert.ok(unit.thunderCast);
  assert.equal(unit.thunderCast.until - unit.thunderCast.startedAt, THUNDER_CHANNEL.duration);
  assert.equal(unit.readyAt, unit.thunderCast.until + THUNDER_CHANNEL.cooldown);
});

test('a cancelled out-of-range windup does not occupy a release slot', () => {
  const board = makeRoster(['hero-liu-bei', 'hero-cao-cao', 'hero-guan-yu']);
  const [cancelled, target, next] = board.soldiers;
  const far = { ...target, x: 100000 };
  cancelled.swingAt = next.swingAt = .1;
  const cues: Parameters<typeof collectAttacks>[7] = [];
  collectAttacks(board, [{ unit: cancelled, target: far }, { unit: next, target }], [], [], [], .1, undefined, cues);
  assert.equal(cancelled.swingAt, undefined);
  assert.equal(board.heroLastReleaseAt, .1);
  assert.deepEqual(cues.filter(c => c.kind === 'muzzle').map(c => c.style), ['jade']);
});
