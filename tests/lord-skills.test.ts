import assert from 'node:assert/strict';
import test from 'node:test';
import { COMBAT_STEP } from '../src/battle/combat/config.ts';
import { COMMANDERS, createBattleFormation } from '../src/battle/combat/formation.ts';
import { LORD_UPGRADE_COST } from '../src/battle/combat/player-progression.ts';
import { ChallengeCombat } from '../src/challenge/combat.ts';
import { LAB_EPISODE, StoryCombat } from '../src/story/episode.ts';
import { CombatSimulation } from '../src/battle/combat/simulation.ts';
import type { Formation, SoldierSpawn } from '../src/battle/combat/simulation.ts';

const teams = ['ally', 'enemy'] as const;
function fixture(soldiers: SoldierSpawn[] = [], armed = false, levels = { ally: 1, enemy: 1 }): Formation {
  const original = createBattleFormation(() => .5);
  return {
    soldiers,
    carts: { ally: { ...original.carts.ally, cannon: armed ? original.carts.ally.cannon : undefined },
      enemy: { ...original.carts.enemy, cannon: armed ? original.carts.enemy.cannon : undefined } },
    command: { timeLimit: 60, teams: {
      ally: { ...COMMANDERS.ally, firstWaveAt: Infinity, lordLevel: levels.ally },
      enemy: { ...COMMANDERS.enemy, firstWaveAt: Infinity, lordLevel: levels.enemy },
    } },
  };
}
function through(combat: CombatSimulation, seconds: number) {
  while (combat.elapsed + 1e-8 < seconds && !combat.result) combat.step();
  assert.ok(combat.elapsed + 1e-8 >= seconds);
}

test('both lords heal their own carts by 15% at most every 15 seconds, without healing soldiers', () => {
  const sim = new CombatSimulation(fixture([{ id: 'wounded', team: 'ally', x: 330, y: 1000, troop: 'guard' }]));
  const unit = sim.soldiers[0];
  unit.hp -= 5;
  unit.readyAt = Infinity; unit.stats = { ...unit.stats, moveSpeed: 0 };
  for (const team of teams) {
    sim.carts[team].hp = 440;
  }
  sim.step();
  const first = sim.elapsed;
  for (const team of teams) {
    const lord = sim.commanders![team].lord!;
    assert.equal(sim.carts[team].hp, 560);
    assert.deepEqual(lord.heal, { at: first, count: 120 });
    assert.equal(lord.nextHealAt, first + 15);
    sim.carts[team].hp = sim.carts[team].maxHp - 4;
  }
  through(sim, first + 15 - COMBAT_STEP);
  assert.equal(unit.hp, unit.maxHp - 5);
  assert.deepEqual(teams.map(team => sim.carts[team].hp), [796, 796]);
  sim.step();
  for (const team of teams) {
    assert.equal(sim.carts[team].hp, sim.carts[team].maxHp);
    assert.equal(sim.commanders![team].lord!.heal!.count, 4);
  }
  sim.carts.enemy.hp = 0;
  sim.step();
  assert.equal(sim.carts.enemy.hp, 0, 'a destroyed cart never revives');
});

test('both commanders order two real long-range shells on the same five-second burst cooldown', () => {
  const sim = new CombatSimulation(fixture([
    { id: 'blue', team: 'ally', troop: 'guard', x: 300, y: 980, maxHp: 5000 },
    { id: 'red', team: 'enemy', troop: 'guard', x: 420, y: 655, maxHp: 5000 },
  ], true));
  for (const unit of sim.soldiers) { unit.readyAt = Infinity; unit.stats = { ...unit.stats, moveSpeed: 0 }; }
  const shots = { ally: [] as number[], enemy: [] as number[] };
  while (sim.elapsed < 6) {
    sim.step();
    for (const shot of sim.projectiles) if (shot.kind === 'shell' && shot.launchedAt === sim.elapsed) {
      assert.equal(shot.targetId, shot.team === 'ally' ? 'red' : 'blue');
      shots[shot.team].push(sim.elapsed);
    }
  }
  for (const team of teams) {
    const [first, second, third, fourth] = shots[team];
    assert.equal(shots[team].length, 4);
    assert.ok(Math.abs(second - first - .30) < 1e-8);
    assert.ok(Math.abs(third - first - 5) <= COMBAT_STEP + 1e-8);
    assert.ok(Math.abs(fourth - third - .30) < 1e-8);
  }
});


test('versus never casts the removed sword for either lord at any level', () => {
  for (let level = 1; level <= 5; level++) {
    const sim = new CombatSimulation(fixture([
      { id: 'blue', team: 'ally', troop: 'guard', x: 310, y: 880, maxHp: 5000 },
      { id: 'red', team: 'enemy', troop: 'guard', x: 410, y: 760, maxHp: 5000 },
    ], false, { ally: level, enemy: 6 - level }));
    for (const unit of sim.soldiers) { unit.readyAt = Infinity; unit.stats = { ...unit.stats, moveSpeed: 0 }; }
    through(sim, 16);
    for (const team of teams) {
      assert.equal('sword' in sim.commanders![team].lord!, false);
      assert.equal('nextSwordAt' in sim.commanders![team].lord!, false);
    }
    assert.ok(sim.soldiers.every(unit => unit.hp === unit.maxHp));
    assert.ok(sim.impacts.every(hit => hit.kind !== 'sword'));
  }
});

test('challenge lord has no flying sword even after all upgrades', () => {
  const sim = new ChallengeCombat([], () => .5, true);
  sim.progression!.coins = 4 * LORD_UPGRADE_COST;
  for (let i = 0; i < 4; i++) assert.ok(sim.progression!.act('upgrade-lord', sim.elapsed));
  while (!sim.result && sim.elapsed < 20) {
    sim.step();
    assert.equal('sword' in sim.commanders!.ally.lord!, false);
    assert.ok(sim.impacts.every(hit => hit.kind !== 'sword'));
  }
  assert.equal(sim.commanders?.enemy, undefined);
});

test('story mode never casts a lord sword, including after all upgrades', () => {
  const sim = new StoryCombat([], () => .5, true, LAB_EPISODE, []);
  sim.progression!.coins = 4 * LORD_UPGRADE_COST;
  for (let i = 0; i < 4; i++) assert.ok(sim.progression!.act('upgrade-lord', sim.elapsed));
  let sawEnemy = false;
  while (!sim.result && sim.elapsed < 20) {
    sim.step();
    sawEnemy ||= sim.soldiers.some(unit => unit.team === 'enemy' && unit.hp > 0);
    assert.equal('sword' in sim.commanders!.ally.lord!, false);
    assert.equal('nextSwordAt' in sim.commanders!.ally.lord!, false);
    assert.ok(sim.impacts.every(hit => hit.kind !== 'sword'));
  }
  assert.ok(sawEnemy, 'exercise the lord with enemies in the story battlefield');
  assert.equal(sim.commanders?.enemy, undefined);
});
