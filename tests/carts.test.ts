import assert from 'node:assert/strict';
import test from 'node:test';
import { CART_DROP_PARTS } from '../src/battle/art.ts';
import type { Team } from '../src/battle/art.ts';
import { CART_CANNONS, CART_DEBRIS_TIME, COMBAT_STEP, SHELL_IMPACT_TIME } from '../src/battle/combat/config.ts';
import type { CannonStats } from '../src/battle/combat/config.ts';
import { BATTLE_FORMATION } from './fixtures/battle.ts';
import { sampleShellArc } from '../src/battle/combat/shell-arc.ts';
import { CombatSimulation } from '../src/battle/combat/simulation.ts';
import type { Formation, SoldierSpawn } from '../src/battle/combat/simulation.ts';
import { BattleState } from '../src/battle/state.ts';

const base = BATTLE_FORMATION.carts;
const shells = (sim: CombatSimulation) => sim.projectiles.filter(projectile => projectile.kind === 'shell');
function until(sim: CombatSimulation, done: () => boolean, ticks = 600) {
  for (let i = 0; i < ticks && !done(); i++) sim.step();
  assert.ok(done(), `condition not reached after ${sim.elapsed}s`);
}
const guard = (id: string, team: SoldierSpawn['team'], x: number, y: number): SoldierSpawn =>
  ({ id, team, troop: 'guard', x, y, maxHp: 500 });
const defend = (...soldiers: SoldierSpawn[]): Formation => ({ soldiers, carts: { ...base, enemy: { ...base.enemy, cannon: undefined } } });

test('cart ignores friendly troops and fires at the nearest enemy in range after aiming', () => {
  const sim = new CombatSimulation(defend(guard('friend', 'ally', 620, 1210),
    guard('farther', 'enemy', 390, 900), guard('nearer', 'enemy', 360, 1050)));
  const [friend, farther, nearer] = sim.soldiers;
  const cannon = sim.carts.ally.cannon!;
  sim.step();
  assert.equal(cannon.aim?.targetId, nearer.id);
  assert.equal(shells(sim).length, 0);
  until(sim, () => shells(sim).length === 1);
  const firstShot = shells(sim)[0];
  assert.equal(firstShot.team, 'ally');
  assert.equal(firstShot.targetId, nearer.id);
  assert.deepEqual({ x: firstShot.x, y: firstShot.y }, CART_CANNONS.ally.muzzles[0]);
  assert.deepEqual(cannon.flash, { ...CART_CANNONS.ally.muzzles[0], at: sim.elapsed, dirX: firstShot.dirX, dirY: firstShot.dirY });
  assert.equal(nearer.hp, nearer.maxHp);
  assert.ok(firstShot.flight);
  const { arc } = firstShot.flight;
  assert.ok(arc.landing.groundY > nearer.y, 'lead the advancing soldier');
  until(sim, () => sim.impacts.some(hit => hit.kind === 'shell'));
  const blast = sim.impacts.find(hit => hit.kind === 'shell')!;
  assert.equal(blast.x, arc.landing.x);
  assert.equal(blast.groundY, arc.landing.groundY);
  assert.ok(Math.abs(blast.groundY - nearer.y) < nearer.radius, 'land within the moving target');
  assert.ok(blast.direction && blast.direction.dirY < 0);
  assert.ok(Math.abs(Math.hypot(blast.direction.dirX, blast.direction.dirY) - 1) < 1e-8);
  assert.equal(nearer.hp, nearer.maxHp - CART_CANNONS.ally.damage);
  assert.equal(farther.hp, farther.maxHp);
  assert.equal(friend.hp, friend.maxHp);
  const firedAt = cannon.flash!.at;
  until(sim, () => sim.elapsed >= cannon.readyAt - COMBAT_STEP);
  assert.equal(cannon.flash!.at, firedAt);
  until(sim, () => cannon.flash!.at > firedAt);
  assert.ok(cannon.flash!.at - firedAt >= CART_CANNONS.ally.cooldown);
  assert.deepEqual({ x: shells(sim)[0].x, y: shells(sim)[0].y }, CART_CANNONS.ally.muzzles[1]);
  assert.deepEqual({ x: cannon.flash!.x, y: cannon.flash!.y }, CART_CANNONS.ally.muzzles[1]);
  assert.ok(cannon.flash!.dirY < 0);
});

test('cart does not fire outside its range and cancels and reacquires during aiming', () => {
  const sim = new CombatSimulation(defend(guard('first', 'enemy', 360, 1050), guard('next', 'enemy', 670, 460)));
  const cannon = sim.carts.ally.cannon!;
  const [first, next] = sim.soldiers;
  sim.step();
  assert.equal(cannon.aim?.targetId, first.id);
  first.y = 430;
  next.y = 430;
  for (let i = 0; i < 33; i++) sim.step();
  assert.equal(cannon.aim, undefined);
  assert.equal(shells(sim).length, 0);
  next.x = 350;
  next.y = 1055;
  sim.step();
  assert.equal(cannon.aim?.targetId, next.id);
  assert.equal(shells(sim).length, 0);
  until(sim, () => shells(sim).length > 0);
  const [shot] = shells(sim);
  next.hp = 0;
  sim.step();
  assert.equal(shells(sim)[0], shot);
  assert.equal(sim.shellMisses.length, 0);
  until(sim, () => sim.shellMisses.length > 0);
  assert.equal(shells(sim).length, 0);
  assert.equal(sim.impacts.length, 0);
  assert.equal(first.hp, first.maxHp);
});

test('the centered shot follows a smooth fixed parabola and never retargets a bystander', () => {
  const sim = new CombatSimulation(defend(
    { ...guard('locked', 'enemy', 314, 1000), hero: 'hero-lu-bu' },
    { ...guard('bystander', 'enemy', 650, 780), hero: 'hero-lu-bu' },
  ));
  // The heroes are fixed targets here; exclude their own long-range attacks.
  for (const unit of sim.soldiers) unit.readyAt = Infinity;
  until(sim, () => shells(sim).length > 0);
  const [shot] = shells(sim);
  assert.ok(shot.flight);
  const { arc } = shot.flight;
  assert.equal(arc.landing.x, arc.from.x);
  const middle = sampleShellArc(arc, .5);
  assert.ok(Math.abs(middle.x - arc.from.x) >= 60, 'a vertical shot has a wider bow');
  assert.ok((arc.from.y + arc.landing.y) / 2 - middle.y >= 50, 'mid-flight lifts above the muzzle-to-landing chord');
  assert.equal(arc.ticks, Math.ceil(Math.hypot(arc.landing.x - arc.from.x, arc.landing.y - arc.from.y) / (shot.speed * COMBAT_STEP)),
    'a taller lobe does not change flight time');
  const [target, bystander] = sim.soldiers;
  const firedAt = sim.elapsed;
  target.x += 180;
  bystander.x = arc.landing.x;
  bystander.y = arc.landing.groundY;
  for (let tick = 1; tick <= arc.ticks; tick++) {
    sim.step();
    const sample = sampleShellArc(arc, tick / arc.ticks);
    assert.deepEqual({ x: shot.x, y: shot.y, dirX: shot.dirX, dirY: shot.dirY }, sample);
    assert.ok(shot.dirY < 0, 'never doubles back along the line of fire');
    assert.equal(shot.flight.arc, arc);
    assert.equal(sim.shellMisses.length, tick === arc.ticks ? 1 : 0);
  }
  assert.equal(shells(sim).length, 0);
  assert.equal(sim.impacts.length, 0);
  const miss = sim.shellMisses[0];
  assert.deepEqual({ x: miss.x, y: miss.y, groundY: miss.groundY }, arc.landing);
  assert.deepEqual(miss.direction, { dirX: shot.dirX, dirY: shot.dirY });
  assert.ok(Math.abs(miss.at - firedAt - arc.ticks * COMBAT_STEP) < 1e-8);
  assert.equal(target.hp, target.maxHp);
  assert.equal(bystander.hp, bystander.maxHp);
});

test('the enemy fires left, right at the blue gear hub, then left on one shared cooldown', () => {
  const stats = CART_CANNONS.enemy;
  const sim = new CombatSimulation({
    soldiers: [{ ...guard('target', 'ally', 360, 610), hero: 'hero-lu-bu' }],
    carts: { ally: { ...base.ally, cannon: undefined }, enemy: base.enemy },
  });
  const cannon = sim.carts.enemy.cannon!;
  const [target] = sim.soldiers;
  target.readyAt = Infinity;
  assert.deepEqual(stats.muzzles.map(muzzle => muzzle.shellTint), ['green', 'blue']);
  assert.deepEqual(stats.muzzles[1], { x: 476, y: 213, shellTint: 'blue' });
  let previous = -1;
  for (const [count, index] of [0, 1, 0].entries()) {
    until(sim, () => (cannon.flash?.at ?? -1) > previous);
    const [shot] = shells(sim);
    assert.equal(shells(sim).length, 1);
    assert.equal(shot.team, 'enemy');
    assert.equal(shot.launchedAt, sim.elapsed);
    assert.deepEqual({ x: shot.x, y: shot.y, shellTint: shot.shellTint }, stats.muzzles[index]);
    assert.deepEqual(cannon.flash, { ...stats.muzzles[index], at: sim.elapsed, dirX: shot.dirX, dirY: shot.dirY });
    if (count > 0) assert.ok(sim.elapsed - previous >= stats.cooldown + stats.windup - 1e-8);
    assert.equal(cannon.muzzleIndex, 1 - index);
    previous = sim.elapsed;
    const hp = target.hp;
    until(sim, () => target.hp < hp);
    assert.equal(target.hp, target.maxHp - (count + 1) * stats.damage);
    assert.equal(sim.impacts.at(-1)?.shellTint, stats.muzzles[index].shellTint);
  }
});

test('enemy shells keep their old tracking while ally shots use arcs', () => {
  const cannon: CannonStats = { reach: 300, windup: .2, cooldown: .8, damage: 25, speed: 600, muzzles: [{ x: 360, y: 667 }] };
  const sim = new CombatSimulation({ soldiers: [], carts: {
    ally: { x: 360, y: 800, radius: 60, maxHp: 100, cannon },
    enemy: { x: 360, y: 600, radius: 60, maxHp: 100, cannon },
  } });
  until(sim, () => shells(sim).length === 2);
  const [ally, enemy] = shells(sim);
  assert.ok(ally.flight);
  assert.equal(enemy.flight, undefined);
  assert.equal(enemy.dirX, 0);
  sim.carts.ally.x += 70;
  sim.step();
  assert.ok(enemy.x > 360 && enemy.dirX > 0);
  assert.equal(ally.flight.arc.landing.x, 360);
});

test('a shot survives its last target, settles at the landing point and keeps its smoke after battle', () => {
  const battle = new BattleState(defend({ ...guard('last', 'enemy', 314, 1000), hero: 'hero-lu-bu' }));
  battle.action('start');
  const sim = battle.combat;
  sim.soldiers[0].readyAt = Infinity;
  while (!shells(sim).length && sim.elapsed < 2) battle.advance(COMBAT_STEP);
  assert.ok(shells(sim).length);
  sim.soldiers[0].hp = 0;
  battle.advance(COMBAT_STEP);
  assert.equal(battle.phase, 'running');
  assert.equal(sim.shellMisses.length, 0);
  while (battle.phase === 'running' && sim.elapsed < 2) battle.advance(COMBAT_STEP);
  assert.equal(battle.phase, 'draw');
  assert.equal(sim.shellMisses.length, 1);
  battle.advance(SHELL_IMPACT_TIME - .1);
  assert.equal(battle.animating, true);
  battle.advance(.11);
  assert.equal(battle.animating, false);
  battle.action('retry');
  assert.deepEqual(battle.combat.shellMisses, []);
});

test('unreachable carts draw without troops, but armed carts in range can trade lethal fire', () => {
  const far = new CombatSimulation({ soldiers: [], carts: base });
  far.step();
  assert.equal(far.result, 'draw');
  assert.equal(shells(far).length, 0);

  const cannon: CannonStats = { reach: 300, windup: .2, cooldown: .8, damage: 25, speed: 600, muzzles: [{ x: 360, y: 667 }] };
  const near = new CombatSimulation({ soldiers: [], carts: {
    ally: { x: 360, y: 800, radius: 60, maxHp: 25, cannon },
    enemy: { x: 360, y: 600, radius: 60, maxHp: 25, cannon },
  } });
  near.step();
  assert.equal(near.result, undefined);
  assert.equal(near.carts.ally.cannon!.aim?.targetId, 'cart-enemy');
  assert.equal(near.carts.enemy.cannon!.aim?.targetId, 'cart-ally');
  until(near, () => !!near.result);
  assert.equal(near.result, 'draw');
  assert.equal(near.carts.ally.hp, 0);
  assert.equal(near.carts.enemy.hp, 0);
  assert.deepEqual(near.impacts.map(impact => impact.kind), ['shell', 'shell']);
});

test('both production carts fire on targets in range and pause freezes shots and cooldown before restart', () => {
  const battle = new BattleState({
    carts: base,
    deploymentTime: BATTLE_FORMATION.deploymentTime,
    soldiers: [guard('near-enemy-cart', 'ally', 365, 605), guard('near-ally-cart', 'enemy', 355, 1040)],
  });
  battle.action('start');
  const sim = battle.combat;
  for (let i = 0; i < 30; i++) battle.advance(COMBAT_STEP);
  assert.ok(sim.deploying);
  assert.ok(!sim.carts.ally.cannon?.aim && !sim.carts.enemy.cannon?.aim);
  for (let i = 0; i < 1200 && !(sim.carts.ally.cannon?.flash && sim.carts.enemy.cannon?.flash); i++) battle.advance(COMBAT_STEP);
  assert.ok(sim.carts.ally.cannon?.flash && sim.carts.enemy.cannon?.flash);
  assert.ok(shells(sim).length > 0);
  battle.action('pause');
  const frozen = structuredClone({ shots: sim.projectiles, carts: sim.carts, time: sim.elapsed });
  battle.advance(.25);
  assert.deepEqual({ shots: sim.projectiles, carts: sim.carts, time: sim.elapsed }, frozen);
  battle.action('reset');
  battle.action('start');
  assert.equal(battle.combat.projectiles.length, 0);
  assert.equal(battle.combat.carts.ally.cannon?.muzzleIndex, 0);
  assert.equal(battle.combat.carts.ally.cannon?.flash, undefined);
  assert.equal(battle.combat.carts.enemy.cannon?.readyAt, 0);
});

const siege: Formation = {
  soldiers: [guard('observer', 'enemy', 670, 450)],
  carts: { ally: { ...base.ally, cannon: undefined }, enemy: { ...base.enemy, cannon: undefined } },
};
function hitCart(sim: CombatSimulation, defender: Team, damage: number) {
  const cart = sim.carts[defender];
  sim.projectiles.push({
    kind: 'shell', team: defender === 'ally' ? 'enemy' : 'ally', targetId: cart.id,
    x: cart.x, y: cart.y - 33, dirX: 0, dirY: 1, damage, speed: 600,
  });
}

test('cart hits release random, distinct parts at health thresholds on both sides', () => {
  for (const team of ['ally', 'enemy'] as const) {
    const parts = CART_DROP_PARTS[team];
    const sim = new CombatSimulation(siege, () => 0);
    const cart = sim.carts[team];
    const other = sim.carts[team === 'ally' ? 'enemy' : 'ally'];
    sim.step();
    assert.deepEqual(cart.debris, []);
    hitCart(sim, team, 1);
    sim.step();
    assert.equal(cart.hp, cart.maxHp - 1);
    assert.deepEqual(cart.debris, []);
    const firstDrop = Math.ceil(cart.maxHp / (parts.length + 1));
    hitCart(sim, team, firstDrop - 1);
    sim.step();
    assert.deepEqual(cart.debris, [{ sprite: parts[0], at: sim.elapsed }]);
    hitCart(sim, team, cart.maxHp);
    hitCart(sim, team, cart.maxHp); // An extra hit on an already destroyed cart must not repeat any drops.
    sim.step();
    assert.equal(cart.hp, 0);
    assert.deepEqual(cart.debris.map(part => part.sprite), parts);
    assert.equal(other.hp, other.maxHp);
    assert.deepEqual(other.debris, []);

    const differentRoll = new CombatSimulation(siege, () => .999);
    hitCart(differentRoll, team, firstDrop);
    differentRoll.step();
    assert.equal(differentRoll.carts[team].debris[0].sprite, parts.at(-1));
  }
});

test('cart debris freezes on pause, lands after a lethal hit, and clears on retry', () => {
  const battle = new BattleState(siege);
  battle.action('start');
  const fullHp = battle.combat.carts.enemy.maxHp;
  hitCart(battle.combat, 'enemy', fullHp / 2);
  battle.advance(COMBAT_STEP);
  assert.ok(battle.combat.carts.enemy.debris.length > 1);
  battle.action('pause');
  const pausedAt = battle.debrisTime;
  battle.advance(CART_DEBRIS_TIME);
  assert.equal(battle.debrisTime, pausedAt);
  assert.equal(battle.animating, false);
  battle.action('resume');
  hitCart(battle.combat, 'enemy', fullHp);
  battle.advance(COMBAT_STEP);
  assert.equal(battle.phase, 'won');
  assert.equal(battle.animating, true);
  const settledAt = battle.elapsed;
  battle.advance(CART_DEBRIS_TIME);
  assert.equal(battle.elapsed, settledAt);
  assert.equal(battle.debrisTime, settledAt + CART_DEBRIS_TIME);
  assert.equal(battle.animating, true, 'the smoke outlasts the detached parts');
  battle.advance(SHELL_IMPACT_TIME - CART_DEBRIS_TIME + .01);
  assert.equal(battle.elapsed, settledAt);
  assert.equal(battle.animating, false);
  battle.action('retry');
  assert.equal(battle.debrisTime, 0);
  assert.equal(battle.combat.carts.enemy.hp, fullHp);
  assert.deepEqual(battle.combat.carts.enemy.debris, []);
});
