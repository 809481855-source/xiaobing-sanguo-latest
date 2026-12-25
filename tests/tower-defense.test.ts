import assert from 'node:assert/strict';
import test from 'node:test';
import { CombatSimulation } from '../src/battle/combat/simulation.ts';
import { createBattleFormation } from '../src/battle/combat/formation.ts';
import { ChallengeCombat } from '../src/challenge/combat.ts';
import { towerBreachTarget, towerThreats } from '../src/battle/combat/tower-defense.ts';
import { COMBAT_STEP } from '../src/battle/combat/config.ts';
import type { CombatBoard, SoldierSpawn } from '../src/battle/combat/model.ts';
import type { CombatCore } from '../src/battle/combat/core.ts';

const random = () => .5;
const board = (sim: CombatCore): CombatBoard => ({ soldiers: sim.soldiers, carts: sim.carts,
  teams: { ally: sim.soldiers.filter(unit => unit.team === 'ally'), enemy: sim.soldiers.filter(unit => unit.team === 'enemy') },
  entities: new Map([...sim.soldiers, ...Object.values(sim.carts).filter(cart => !!cart)].map(unit => [unit.id, unit])) });
const base = createBattleFormation(random, null, true);
const unarmed = { ally: { ...base.carts.ally, cannon: undefined }, enemy: { ...base.carts.enemy!, cannon: undefined } };
const spawn = (id: string, team: 'ally' | 'enemy', x: number, y: number, hero = false): SoldierSpawn =>
  ({ id, team, x, y, troop: 'guard', maxHp: 5000, ...(hero && { hero: 'hero-liu-bei' as const }) });

for (const team of ['ally', 'enemy'] as const) test(`${team}: heroes and troops defend the cart against an immediate enemy hero before a distant troop`, () => {
  const foe = team === 'ally' ? 'enemy' : 'ally';
  const home = unarmed[team];
  const dir = team === 'ally' ? -1 : 1;
  const sim = new CombatSimulation({ carts: unarmed, soldiers: [
    spawn('hero', team, 350, home.y + dir * 160, true),
    spawn('guard', team, 310, home.y + dir * 180),
    spawn('intruder', foe, 350, home.y + dir * 100, true),
    spawn('distant', foe, 550, home.y + dir * 420),
  ] }, random);
  sim.step();
  const hero = sim.soldiers.find(unit => unit.id === 'hero')!;
  const guard = sim.soldiers.find(unit => unit.id === 'guard')!;
  assert.equal(towerThreats(board(sim), team)[0]?.id, 'intruder');
  assert.equal(hero.targetId, 'intruder');
  assert.equal(guard.targetId, 'intruder');
  sim.soldiers.find(unit => unit.id === 'intruder')!.hp = 0;
  sim.step();
  assert.equal(hero.targetId, 'distant', 'resume attack after immediate danger is gone');
});

for (const attacker of ['ally', 'enemy'] as const) test(`${attacker}: an unblocked soldier past the enemy line attacks the enemy cart; nearby defenders intercept`, () => {
  const defender = attacker === 'ally' ? 'enemy' : 'ally';
  const cart = unarmed[defender];
  const y = attacker === 'ally' ? 435 : 1200;
  const remote = attacker === 'ally' ? 750 : 850;
  const sim = new CombatSimulation({ carts: unarmed, soldiers: [
    spawn('breacher', attacker, 360, y), spawn('defender', defender, 550, remote),
  ] }, random);
  const unit = sim.soldiers[0], guard = sim.soldiers[1];
  assert.equal(towerBreachTarget(board(sim), unit)?.id, sim.carts[defender]!.id);
  sim.step();
  assert.equal(unit.targetId, sim.carts[defender]!.id);
  for (let i = 0; i < Math.ceil(3 / COMBAT_STEP) && sim.carts[defender]!.hp === cart.maxHp; i++) sim.step();
  assert.ok(sim.carts[defender]!.hp < cart.maxHp, 'cart receives real damage even though a distant defender lives');
  guard.x = unit.x + 40; guard.y = unit.y; guard.hp = guard.maxHp;
  unit.swingAt = undefined;
  assert.equal(towerBreachTarget(board(sim), unit), undefined);
  sim.step();
  assert.equal(unit.targetId, guard.id, 'nearby defender blocks the path to the cart');
});

test('challenge uses the same threat and breach rules with only the allied cart', () => {
  const sim = new ChallengeCombat([], random, true);
  assert.ok(sim.actProgression('ally', 'refresh-heroes'));
  assert.ok(sim.actProgression('ally', 'hero-card-1'));
  const intruder = spawn('invader', 'enemy', 360, 1200);
  // Challenge normally spawns enemies through its wave schedule; reuse its shared roster through a normal wave.
  while (!sim.soldiers.some(unit => unit.team === 'enemy')) sim.step();
  const enemy = sim.soldiers.find(unit => unit.team === 'enemy')!;
  enemy.x = intruder.x; enemy.y = intruder.y; enemy.entry = undefined;
  sim.step();
  assert.equal(towerThreats(board(sim), 'ally')[0]?.id, enemy.id);
  assert.equal(sim.soldiers.find(unit => unit.hero)?.targetId, enemy.id);
  assert.equal(sim.carts.enemy, undefined);
});


for (const troop of ['guard', 'archer'] as const) test(`${troop}: an enemy hero blocking a breached route takes priority over distant soldiers`, () => {
  const sim = new CombatSimulation({ carts: unarmed, soldiers: [
    { ...spawn('breacher', 'enemy', 360, 1200), troop },
    spawn('blocker', 'ally', 400, 1180, true), spawn('distant', 'ally', 500, 800),
  ] }, random);
  sim.step();
  assert.equal(sim.soldiers.find(unit => unit.id === 'breacher')?.targetId, 'blocker');
});


test('a hero physically blocking the advance is engaged even before the formation line', () => {
  const sim = new CombatSimulation({ carts: unarmed, soldiers: [
    spawn('advancer', 'ally', 360, 800),
    spawn('blocker', 'enemy', 400, 800, true), spawn('distant', 'enemy', 600, 600),
  ] }, random);
  sim.step();
  assert.equal(sim.soldiers.find(unit => unit.id === 'advancer')?.targetId, 'blocker');
});
