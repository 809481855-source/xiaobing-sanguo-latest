import assert from 'node:assert/strict';
import test from 'node:test';
import { ARENA, CAVALRY_CHARGE as CHARGE, COMBAT_STEP, RECRUIT_STATS } from '../src/battle/combat/config.ts';
import type { Soldier, SoldierSpawn } from '../src/battle/combat/model.ts';
import { CombatSimulation } from '../src/battle/combat/simulation.ts';
import { BattleState } from '../src/battle/state.ts';
import { troopPose } from '../src/battle/troop-animation.ts';
import { BATTLE_FORMATION } from './fixtures/battle.ts';

const carts = {
  ally: { ...BATTLE_FORMATION.carts.ally, cannon: undefined },
  enemy: { ...BATTLE_FORMATION.carts.enemy, cannon: undefined },
};
const rider = (id: string, team: Soldier['team'], x: number, y: number, raidLane?: number): SoldierSpawn =>
  ({ id, team, troop: 'cavalry', x, y, raidLane });
const recruit = (unit: Soldier) => {
  unit.recruitedAt = 0;
  unit.stats = RECRUIT_STATS[unit.troop];
  unit.radius = unit.stats.radius;
};
const tick = (sim: CombatSimulation, count: number) => { for (let i = 0; i < count; i++) sim.step(); };

for (const troop of ['guard', 'cavalry'] as const) test(`entering ${troop} stop at first contact and trade melee blows`, () => {
  const sim = new CombatSimulation({ carts, soldiers: [
    { ...rider('left', 'ally', 250, 800, troop === 'cavalry' ? 80 : undefined), troop },
    { ...rider('right', 'enemy', 280, 800, troop === 'cavalry' ? 640 : undefined), troop },
  ] });
  const [left, right] = sim.soldiers;
  for (const unit of sim.soldiers) {
    recruit(unit);
    unit.hp = unit.maxHp = 100;
    const other = unit === left ? right : left;
    unit.entry = { startY: 1600, mergeY: 1205, merged: true, destination: { x: other.x + (unit === left ? 60 : -60), y: 800 } };
    unit.targetId = sim.carts[other.team].id;
  }
  sim.step();
  assert.equal(left.targetId, right.id);
  assert.equal(right.targetId, left.id);
  for (const unit of sim.soldiers) {
    assert.equal(unit.entry, undefined);
    assert.equal(unit.mode, 'windup');
    assert.equal(unit.charge, undefined, 'point-blank melee has priority over the charge');
  }
  const originalX = sim.soldiers.map(unit => unit.x);
  tick(sim, Math.ceil(left.stats.windup / COMBAT_STEP));
  assert.deepEqual(sim.soldiers.map(unit => unit.x), originalX);
  assert.deepEqual(sim.soldiers.map(unit => unit.hp), [100 - right.stats.damage, 100 - left.stats.damage]);
  tick(sim, 10);
  assert.deepEqual(sim.soldiers.map(unit => unit.x), originalX, 'do not run past each other during attack cooldown');
});

test('a cavalry charge catches a moving enemy, hits once and knocks it into a short airborne arc', () => {
  const state = new BattleState({ carts, soldiers: [
    rider('rider', 'ally', 250, 785, 88),
    { id: 'target', team: 'enemy', troop: 'guard', x: 337, y: 785, maxHp: 100 },
    { id: 'lure', team: 'ally', troop: 'guard', x: 660, y: 785 },
  ] });
  state.action('start');
  const sim = state.combat;
  const [horse, target, lure] = sim.soldiers;
  for (const unit of sim.soldiers) recruit(unit);
  // Lock another soldier so the target walks away without bypassing defenders to attack a cart.
  target.targetId = lure.id;
  const targetStartX = target.x;
  lure.stats = { ...lure.stats, moveSpeed: 0 };
  state.advance(COMBAT_STEP);
  assert.equal(horse.charge?.targetId, target.id);
  assert.ok(horse.x - 250 > horse.stats.moveSpeed * COMBAT_STEP * 3);
  assert.equal(target.hp, 100);
  state.action('pause');
  const x = horse.x;
  state.advance(.2);
  assert.equal(horse.x, x);
  assert.equal(target.hp, 100);
  state.action('resume');
  for (let i = 0; i < 24 && !target.knockback; i++) state.advance(COMBAT_STEP);
  assert.ok(target.knockback && target.knockback.dirX > .99);
  assert.ok(target.x > targetStartX, 'the target was moving away before contact');
  assert.ok(horse.x < target.x, 'the cavalry stops at contact rather than riding through');
  assert.equal(target.hp, 100 - Math.round(horse.stats.damage * CHARGE.damageMultiplier));
  assert.equal(horse.charge, undefined);
  assert.ok((horse.chargeReadyAt ?? 0) > state.elapsed + 2);
  const contactX = target.x;
  tick(sim, 8);
  assert.equal(target.swingAt, undefined);
  assert.ok(target.x > contactX + 45 && target.x < contactX + CHARGE.knockbackDistance);
  assert.ok(troopPose(target, sim.elapsed).dy < -25);
  tick(sim, Math.ceil(CHARGE.knockbackTime / COMBAT_STEP) - 8);
  assert.ok(Math.abs(target.x - contactX - CHARGE.knockbackDistance) < .01);
  assert.equal(sim.impacts.filter(hit => hit.targetId === target.id).length, 1);
  sim.step();
  assert.equal(target.knockback, undefined);
  assert.equal(horse.charge, undefined, 'cannot restart the skill during cooldown');
});

test('a target that escapes the charge takes no damage or knockback', () => {
  const sim = new CombatSimulation({ carts, soldiers: [
    rider('left', 'ally', 250, 800),
    { id: 'target', team: 'enemy', troop: 'guard', x: 338, y: 800 },
  ] });
  const [left, target] = sim.soldiers;
  sim.soldiers.forEach(recruit);
  sim.step();
  assert.ok(left.charge);
  target.x = 630;
  tick(sim, Math.ceil(CHARGE.maxTime / COMBAT_STEP) + 1);
  assert.equal(left.charge, undefined);
  assert.ok((left.chargeReadyAt ?? 0) > sim.elapsed);
  assert.equal(target.hp, target.maxHp);
  assert.equal(target.knockback, undefined);
  assert.equal(sim.impacts.length, 0);
});

test('opposing mounted charges trade simultaneously and knockback stays inside the battlefield', () => {
  const sim = new CombatSimulation({ carts, soldiers: [rider('left', 'ally', ARENA.left + 8, 800), rider('right', 'enemy', ARENA.left + 95, 800)] });
  const [left, right] = sim.soldiers;
  sim.soldiers.forEach(recruit);
  for (let i = 0; i < 25 && !left.knockback; i++) sim.step();
  assert.ok(left.knockback && right.knockback);
  assert.equal(left.knockback.at, right.knockback.at);
  assert.ok(left.knockback.dirX < -.99 && right.knockback.dirX > .99);
  tick(sim, Math.ceil(CHARGE.knockbackTime / COMBAT_STEP));
  assert.equal(left.x, ARENA.left);
  assert.equal(left.hp, right.hp);
});

test('a charge can damage a general but never moves the general out of their slot', () => {
  const sim = new CombatSimulation({ carts, soldiers: [
    rider('horse', 'enemy', 250, 785),
    { id: 'general', team: 'ally', troop: 'guard', hero: 'hero-guan-yu', x: 337, y: 785, maxHp: 100 },
  ] });
  const [horse, general] = sim.soldiers;
  recruit(horse);
  for (let i = 0; i < 25 && general.hp === 100; i++) sim.step();
  assert.equal(general.hp, 100 - Math.round(horse.stats.damage * CHARGE.damageMultiplier));
  assert.equal(general.knockback, undefined);
  tick(sim, 10);
  assert.deepEqual([general.x, general.y], [337, 785]);
});
