import assert from 'node:assert/strict';
import test from 'node:test';
import { COMBAT_STEP, TROOP_STATS } from '../src/battle/combat/config.ts';
import { BATTLE_FORMATION } from './fixtures/battle.ts';
import { GENERAL_SLOTS } from '../src/battle/combat/formation.ts';
import { CombatSimulation } from '../src/battle/combat/simulation.ts';
import type { SoldierSpawn } from '../src/battle/combat/simulation.ts';
import { BattleState } from '../src/battle/state.ts';

const unarmedCarts = {
  ally: { ...BATTLE_FORMATION.carts.ally, cannon: undefined },
  enemy: { ...BATTLE_FORMATION.carts.enemy, cannon: undefined },
};
const formation = (...soldiers: SoldierSpawn[]) => ({ soldiers, carts: unarmedCarts });
const tick = (battle: CombatSimulation, count: number) => { for (let i = 0; i < count; i++) battle.step(); };
function until(sim: CombatSimulation, condition: () => boolean, maxTicks = 1200) {
  for (let i = 0; i < maxTicks && !condition(); i++) sim.step();
  assert.ok(condition(), `condition not reached after ${sim.elapsed}s`);
}

test('soldiers pick the nearest opposing troop and chase it, ignoring allies and carts', () => {
  const sim = new CombatSimulation(formation(
    { id: 'chaser', team: 'ally', troop: 'cavalry', x: 350, y: 810 },
    { id: 'friend', team: 'ally', troop: 'guard', x: 405, y: 809 },
    { id: 'farther', team: 'enemy', troop: 'guard', x: 510, y: 620 },
    { id: 'nearer', team: 'enemy', troop: 'guard', x: 350, y: 661 },
  ));
  const [chaser, , farther, nearer] = sim.soldiers;
  sim.step();
  assert.equal(chaser.targetId, 'nearer');
  assert.equal(chaser.mode, 'chasing');
  assert.ok(Math.abs(chaser.y - (810 - TROOP_STATS.cavalry.moveSpeed * COMBAT_STEP)) < 1e-7);
  assert.equal(chaser.x, 350);
  assert.equal(nearer.hp, nearer.maxHp);
  assert.equal(sim.carts.enemy.hp, sim.carts.enemy.maxHp);
  // A live lock is kept when another enemy gets closer but remains out of charge and attack range.
  farther.x = 487;
  farther.y = 790;
  sim.step();
  assert.equal(chaser.targetId, 'nearer');
});

test('soldiers on either team lock a nearby enemy and face the replacement after it falls', () => {
  for (const team of ['ally', 'enemy'] as const) {
    const opponent = team === 'ally' ? 'enemy' : 'ally';
    const sim = new CombatSimulation(formation(
      { id: 'soldier', team, troop: 'guard', x: 360, y: 800 },
      { id: 'left', team: opponent, troop: 'guard', hero: 'hero-lu-bu', x: 310, y: 800, maxHp: 13 },
      { id: 'right', team: opponent, troop: 'guard', hero: 'hero-guan-yu', x: 420, y: 800, maxHp: 1000 },
    ));
    const [soldier, left, right] = sim.soldiers;
    until(sim, () => soldier.mode === 'windup');
    assert.equal(soldier.targetId, left.id);
    assert.ok(soldier.aimX < 0);
    until(sim, () => left.hp === 0);
    sim.step();
    assert.equal(soldier.targetId, right.id);
    assert.ok(soldier.aimX > 0);
  }
});

test('melee stops within reach, winds up, damages once per attack, and reacquires after a kill', () => {
  const sim = new CombatSimulation(formation(
    { id: 'rider', team: 'ally', troop: 'cavalry', x: 298, y: 785 },
    { id: 'front', team: 'enemy', troop: 'guard', x: 395, y: 785, maxHp: 30 },
    { id: 'rear', team: 'enemy', troop: 'archer', x: 595, y: 900 },
  ));
  const [rider, front, rear] = sim.soldiers;
  rider.chargeReadyAt = Infinity; // Isolate the normal melee attack.
  until(sim, () => rider.mode === 'windup');
  const stoppedAt = rider.x;
  assert.equal(front.hp, 30);
  tick(sim, 4);
  assert.equal(rider.x, stoppedAt);
  assert.equal(front.hp, 30);
  until(sim, () => front.hp < 30);
  assert.equal(front.hp, 30 - TROOP_STATS.cavalry.damage);
  const firstHit = sim.elapsed;
  tick(sim, 10);
  assert.equal(front.hp, 30 - TROOP_STATS.cavalry.damage);
  until(sim, () => !front.hp);
  assert.ok(sim.elapsed - firstHit >= TROOP_STATS.cavalry.cooldown);
  assert.equal(front.mode, 'fallen');
  assert.equal(front.targetId, undefined);
  sim.step();
  assert.equal(rider.targetId, rear.id);
  assert.equal(sim.carts.enemy.hp, sim.carts.enemy.maxHp);
});

test('a melee windup misses a target that moves out of range before contact', () => {
  const sim = new CombatSimulation(formation(
    { id: 'attacker', team: 'ally', troop: 'guard', x: 300, y: 800 },
    { id: 'runner', team: 'enemy', troop: 'guard', x: 358, y: 800 },
  ));
  const [attacker, runner] = sim.soldiers;
  sim.step();
  assert.equal(attacker.mode, 'windup');
  runner.x = 520;
  tick(sim, 15);
  assert.equal(runner.hp, runner.maxHp);
  assert.equal(sim.impacts.length, 0);
  assert.ok(attacker.readyAt > sim.elapsed);
});

test('archers fire a traveling projectile, which can hit after the archer falls', () => {
  const sim = new CombatSimulation(formation(
    { id: 'bow', team: 'ally', troop: 'archer', x: 220, y: 700, maxHp: 14 },
    { id: 'guard', team: 'enemy', troop: 'guard', x: 462, y: 700 },
    { id: 'enemy-bow', team: 'enemy', troop: 'archer', x: 222, y: 828 },
  ));
  const [bow, guard, opposingBow] = sim.soldiers;
  // Put the guard nearest at target-acquisition time, then move the enemy bow into range.
  opposingBow.y = 970;
  sim.step();
  assert.equal(bow.targetId, guard.id);
  opposingBow.y = 825;
  until(sim, () => sim.projectiles.some(arrow => arrow.team === 'ally'));
  const arrow = sim.projectiles.find(p => p.team === 'ally')!;
  assert.equal(arrow.targetId, guard.id);
  assert.equal(guard.hp, guard.maxHp);
  tick(sim, 3);
  assert.equal(guard.hp, guard.maxHp);
  until(sim, () => bow.hp === 0);
  assert.equal(guard.hp, guard.maxHp);
  until(sim, () => guard.hp < guard.maxHp);
  assert.equal(guard.hp, guard.maxHp - TROOP_STATS.archer.damage);
});

test('surviving troops can destroy either cart without a scripted barrage', () => {
  for (const team of ['ally', 'enemy'] as const) {
    const expected = team === 'ally' ? 'won' : 'lost';
    const sim = new CombatSimulation(formation({ id: 'lancer', team, troop: 'lancer', x: 359, y: 790 }));
    sim.step();
    const own = sim.carts[team];
    const opponent = sim.carts[team === 'ally' ? 'enemy' : 'ally'];
    assert.equal(sim.soldiers[0].targetId, opponent.id);
    assert.equal(sim.projectiles.length, 0);
    assert.equal(opponent.hp, opponent.maxHp);
    const strikeCycles = Math.ceil(opponent.maxHp / TROOP_STATS.lancer.damage);
    until(sim, () => !!sim.result, Math.ceil((10 + strikeCycles * (TROOP_STATS.lancer.windup + TROOP_STATS.lancer.cooldown)) / COMBAT_STEP));
    assert.equal(sim.result, expected);
    assert.equal(opponent.hp, 0);
    assert.equal(own.hp, own.maxHp);
  }
});

test('simultaneous lethal attacks trade and a fight with no troops left ends in a draw', () => {
  const sim = new CombatSimulation(formation(
    { id: 'a', team: 'ally', troop: 'guard', x: 320, y: 800, maxHp: 13 },
    { id: 'b', team: 'enemy', troop: 'guard', x: 380, y: 800, maxHp: 13 },
  ));
  until(sim, () => !!sim.result);
  assert.equal(sim.result, 'draw');
  assert.deepEqual(sim.soldiers.map(u => u.hp), [0, 0]);
  assert.equal(sim.impacts.length, 2);
  const finishedAt = sim.elapsed;
  tick(sim, 20);
  assert.equal(sim.elapsed, finishedAt);
});

test('fixed-step combat with the same random sequence is identical at 30 and 120 FPS', () => {
  const states = [30, 120].map(fps => {
    const b = new BattleState(undefined, () => {
      let seed = 42;
      return () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
    });
    b.action('start');
    for (let i = 0; i < fps * 5; i++) b.advance(1 / fps);
    return b;
  });
  assert.equal(states[0].elapsed, 5);
  assert.equal(states[1].elapsed, 5);
  assert.deepEqual(states[0].combat.soldiers, states[1].combat.soldiers);
  assert.deepEqual(states[0].combat.projectiles, states[1].combat.projectiles);
  assert.deepEqual(states[0].combat.impacts, states[1].combat.impacts);
});

test('default battle moves, pauses, resolves, and replays from an empty formation', () => {
  const state = new BattleState(undefined, () => () => .5);
  assert.equal(state.combat.soldiers.length, 0);
  state.advance(5);
  assert.equal(state.elapsed, 0);
  state.action('start');
  const spawn = state.alliedGenerals[0];
  for (let i = 0; i < 50; i++) state.advance(1 / 60);
  assert.equal(state.combat.soldiers[0].y, spawn.y);
  state.action('pause');
  const frozen = structuredClone(state.combat);
  state.advance(10);
  assert.deepEqual(structuredClone(state.combat), frozen);
  state.action('resume');
  for (let i = 0; i <= BATTLE_FORMATION.command!.timeLimit / COMBAT_STEP && !state.combat.result; i++) {
    if (state.combat.orderReady) state.action('order-shield');
    state.advance(1 / 60);
  }
  assert.ok(['won', 'lost', 'draw'].includes(state.phase));
  const { ally, enemy } = state.combat.carts;
  assert.equal(state.phase, ally.hp > enemy.hp ? 'won' : ally.hp < enemy.hp ? 'lost' : 'draw');
  assert.ok(state.elapsed <= BATTLE_FORMATION.command!.timeLimit!);
  assert.ok(state.combat.commanders?.ally.lord && state.combat.commanders.enemy.lord);
  state.action('retry');
  assert.equal(state.phase, 'running');
  assert.equal(state.combat.soldiers.length, 0);
  assert.ok(state.combat.deploying);
  assert.equal(state.combat.projectiles.length, 0);
  assert.equal(state.combat.commanders?.ally.wave, undefined);
  assert.equal(state.combat.commanders?.enemy.lord?.lastVolleyAt, undefined);
  state.action('pause');
  state.action('reset');
  assert.equal(state.phase, 'ready');
  assert.equal(state.elapsed, 0);
  assert.equal(state.combat.soldiers.length, 0);
});


test('both lords summon generals one at a time, including across pause', () => {
  const state = new BattleState(BATTLE_FORMATION);
  state.action('start');
  const combat = state.combat;
  state.action('start');
  assert.equal(state.combat, combat);
  assert.equal(combat.soldiers.length, 0);
  for (const team of ['ally', 'enemy'] as const) {
    const slots = GENERAL_SLOTS.filter(slot => slot.team === team);
    assert.deepEqual(slots.map(slot => slot.number), [1, 2, 3, 4, 5]);
    assert.deepEqual(slots.map(({ x, y }) => [x, y]),
      BATTLE_FORMATION.soldiers.filter(unit => unit.team === team).map(({ x, y }) => [x, y]));
  }
  state.advance(.25);
  assert.ok(combat.deploying);
  assert.ok(combat.soldiers.every(unit => !unit.targetId));
  assert.equal(combat.soldiers.filter(unit => unit.hero).length, 0);
  state.action('pause');
  state.advance(.25);
  assert.equal(state.elapsed, .25);
  state.action('resume');
  state.advance(.25);
  state.advance(.25);
  assert.equal(combat.deploying, false);
  assert.equal(combat.soldiers.filter(unit => unit.hero).length, 2);
  for (let index = 2; index <= 5; index++) {
    while (state.elapsed + 1e-8 < .65 + (index - 1) * 2) state.advance(1 / 60);
    assert.equal(combat.soldiers.filter(unit => unit.hero).length, index * 2);
    for (const team of ['ally', 'enemy'] as const) {
      const unit = combat.soldiers.find(unit => unit.id === `${team}-general-${index}`);
      assert.equal(unit?.hero, BATTLE_FORMATION.soldiers.find(slot => slot.id === unit?.id)?.hero);
    }
  }
});

test('generals on both teams hold their slots through combat and body collisions', () => {
  const sim = new CombatSimulation(formation(
    { id: 'ally-general', team: 'ally', troop: 'guard', hero: 'hero-guan-yu', x: 300, y: 800 },
    { id: 'enemy-general', team: 'enemy', troop: 'guard', hero: 'hero-lu-bu', x: 310, y: 800 },
    { id: 'ally-soldier', team: 'ally', troop: 'guard', x: 300, y: 800 },
    { id: 'enemy-soldier', team: 'enemy', troop: 'guard', x: 310, y: 800 },
  ));
  const [ally, enemy, soldier] = sim.soldiers;
  tick(sim, 30);
  assert.deepEqual([ally.x, ally.y], [300, 800]);
  assert.deepEqual([enemy.x, enemy.y], [310, 800]);
  assert.notDeepEqual([soldier.x, soldier.y], [300, 800]);
});

test('generals on both teams fire across the field and prefer local targets of the same tier', () => {
  for (const team of ['ally', 'enemy'] as const) for (const troop of ['guard', 'archer'] as const) {
    const opponent = team === 'ally' ? 'enemy' : 'ally';
    const sim = new CombatSimulation(formation(
      { id: 'general', team, troop, hero: 'hero-guan-yu', x: 160, y: 800 },
      { id: 'locked', team: opponent, troop: 'guard', hero: 'hero-lu-bu', x: 620, y: 800, maxHp: 1000 },
      { id: 'preferred', team: opponent, troop: 'guard', hero: 'hero-zhang-fei', x: 675, y: 800, maxHp: 1000 },
    ));
    const [general, locked, preferred] = sim.soldiers;
    locked.readyAt = preferred.readyAt = Infinity;
    const baseRange = general.radius + general.stats.reach + preferred.radius;
    const localRange = baseRange * 1.5;
    sim.step();
    assert.equal(general.targetId, locked.id);
    until(sim, () => sim.projectiles.some(shot => shot.team === team && shot.targetId === locked.id));
    preferred.x = general.x + localRange + 1;
    sim.step();
    assert.equal(general.targetId, locked.id, 'hold the distant lock while no local option is available');
    preferred.x = general.x + localRange;
    sim.step();
    assert.equal(general.targetId, preferred.id, 'the inclusive 1.5x local zone takes priority over the existing distant lock');
    until(sim, () => preferred.hp < preferred.maxHp);
    assert.deepEqual([general.x, general.y], [160, 800]);
  }
});

test('generals switch to troops before generals before carts, without redirecting shots in flight', () => {
  for (const team of ['ally', 'enemy'] as const) {
    const opponent = team === 'ally' ? 'enemy' : 'ally';
    const sim = new CombatSimulation({
      ...formation(
        { id: 'shooter', team, troop: 'archer', hero: 'hero-zhuge-liang', x: 350, y: 800, maxHp: 1000 },
        { id: 'enemy-general', team: opponent, troop: 'guard', hero: 'hero-lu-bu', x: 680, y: 440, maxHp: 1000 },
        { id: 'enemy-troop', team: opponent, troop: 'guard', x: 670, y: 450, maxHp: 1000 },
      ),
      carts: { ...unarmedCarts, [opponent]: { ...unarmedCarts[opponent], x: 405, y: 800, maxHp: 1000 } },
    });
    const [shooter, general, troop] = sim.soldiers;
    const cart = sim.carts[opponent];
    const firedAt = (id: string) => sim.projectiles.find(shot => shot.team === team && shot.targetId === id);
    sim.step();
    assert.equal(shooter.targetId, troop.id, 'shoot distant troops instead of the nearby cart');
    general.x = 455; general.y = 800;
    sim.step();
    assert.equal(shooter.targetId, troop.id, 'distant troops also take priority over a nearby general');
    until(sim, () => !!firedAt(troop.id));
    troop.hp = 0;
    sim.step();
    assert.equal(shooter.targetId, general.id);
    until(sim, () => !!firedAt(general.id));
    general.hp = 0;
    sim.step();
    assert.equal(shooter.targetId, cart.id);
    until(sim, () => !!firedAt(cart.id));
    const inFlight = firedAt(cart.id)!;
    troop.hp = troop.maxHp;
    sim.step();
    assert.equal(shooter.targetId, troop.id);
    assert.equal(inFlight.targetId, cart.id);
  }
});


test('every production hero slot can land a long-range barrage on an unguarded opposing cart', () => {
  for (const { id, team, x, y } of GENERAL_SLOTS) {
    const sim = new CombatSimulation(formation({ id, team, x, y, hero: 'hero-liu-bei', troop: 'guard' }));
    const cart = sim.carts[team === 'ally' ? 'enemy' : 'ally'];
    until(sim, () => sim.projectiles.some(shot => shot.kind === 'wave' && shot.targetId === cart.id));
    assert.equal(cart.hp, cart.maxHp, 'the distant shot must travel before damaging the cart');
    until(sim, () => cart.hp < cart.maxHp);
    assert.equal(cart.maxHp - cart.hp, TROOP_STATS.guard.damage);
    assert.ok(sim.impacts.some(hit => hit.targetId === cart.id && hit.kind === 'wave'));
  }
});

test('heroes cannot target a defended cart even if their troops have crossed midfield', () => {
  for (const team of ['ally', 'enemy'] as const) {
    const opponent = team === 'ally' ? 'enemy' : 'ally';
    const sim = new CombatSimulation(formation(
      { id: 'shooter', team, troop: 'guard', hero: 'hero-liu-bei', x: 345, y: team === 'ally' ? 1070 : 425 },
      { id: 'defender', team: opponent, troop: 'guard', hero: 'hero-zhang-fei', x: 545, y: team === 'ally' ? 425 : 1070 },
      { id: 'vanguard', team, troop: 'guard', x: 345, y: team === 'ally' ? 1020 : 475 },
    ));
    const [shooter, defender, vanguard] = sim.soldiers;
    tick(sim, 12);
    assert.equal(shooter.targetId, defender.id);
    assert.ok(sim.projectiles.some(shot => shot.targetId === defender.id));
    vanguard.y = team === 'ally' ? 790 : 810;
    tick(sim, 45);
    assert.equal(shooter.targetId, defender.id);
    assert.ok(!sim.projectiles.some(shot => shot.targetId === sim.carts[opponent].id));
    assert.equal(sim.carts[opponent].hp, sim.carts[opponent].maxHp);
    defender.hp = 0;
    sim.step();
    assert.equal(shooter.targetId, sim.carts[opponent].id);
    until(sim, () => sim.impacts.some(hit => hit.kind === 'wave' && hit.targetId === sim.carts[opponent].id));
  }
});

test('troops defend their cart while cannons preserve targeting priority on both sides', () => {
  for (const team of ['ally', 'enemy'] as const) {
    const opponent = team === 'ally' ? 'enemy' : 'ally';
    const cannon = { reach: 180, windup: .2, cooldown: .6, damage: 1, speed: 700, muzzles: [{ x: 350, y: 800 }] } as const;
    const sim = new CombatSimulation({
      ...formation(
        { id: 'ours', team, x: 350, y: 800, troop: 'cavalry', raidLane: 88 },
        { id: 'general', team: opponent, x: 415, y: 800, troop: 'guard', hero: 'hero-liu-bei', maxHp: 1000 },
        { id: 'troop', team: opponent, x: 650, y: 460, troop: 'guard', maxHp: 1000 },
      ),
      carts: { [team]: { x: 350, y: 800, radius: 60, maxHp: 100, cannon },
        [opponent]: { x: 440, y: 790, radius: 60, maxHp: 100 } } as typeof unarmedCarts,
    });
    const [ours, general, troop] = sim.soldiers;
    const shooter = sim.carts[team].cannon!;
    sim.step();
    assert.equal(ours.targetId, general.id, 'the enemy hero threatening our cart takes priority over a distant troop');
    assert.equal(shooter.aim, undefined, 'distant troop blocks closer hero and cart targets');
    troop.hp = 0;
    sim.step();
    assert.equal(ours.targetId, general.id);
    assert.equal(shooter.aim?.targetId, general.id);
    general.hp = 0;
    sim.step();
    assert.equal(ours.targetId, sim.carts[opponent].id);
    assert.equal(shooter.aim?.targetId, sim.carts[opponent].id);
    troop.hp = troop.maxHp;
    sim.step();
    assert.equal(ours.targetId, troop.id);
    assert.equal(shooter.aim, undefined, 'a newly eligible troop interrupts aiming at the cart');
  }
});

test('prebattle swaps move the complete general between fixed slots and persist only in this battle state', () => {
  const state = new BattleState(undefined, () => () => .5);
  const original = state.alliedGenerals;
  const startCombat = state.combat;
  state.action('slot-2');
  assert.equal(state.selectedSlot, undefined);
  state.action('arrange');
  assert.equal(state.phase, 'arranging');
  state.action('start');
  state.advance(.25);
  assert.equal(state.combat, startCombat);
  assert.equal(state.elapsed, 0);
  state.action('slot-1');
  assert.equal(state.selectedSlot, 0);
  state.action('slot-1');
  assert.equal(state.selectedSlot, undefined);
  assert.deepEqual(state.alliedGenerals, original);
  state.action('slot-1');
  state.action('slot-3');
  assert.equal(state.selectedSlot, undefined);
  const swapped = original.map(unit => ({ ...unit }));
  for (const [to, from] of [[0, 2], [2, 0]]) {
    swapped[to] = { ...original[from], x: original[to].x, y: original[to].y, id: original[to].id };
  }
  assert.deepEqual(state.alliedGenerals, swapped);
  assert.deepEqual(new BattleState(undefined, () => () => .5).alliedGenerals, original);
  state.action('slot-2');
  state.action('confirm');
  assert.equal(state.phase, 'ready');
  assert.equal(state.selectedSlot, undefined);

  const checkDeployment = () => {
    assert.equal(state.combat.soldiers.length, 0);
    for (let i = 0; i < 39; i++) state.advance(1 / 60);
    assert.equal(state.combat.soldiers.find(unit => unit.id === 'ally-general-1')?.hero, swapped[0].hero);
    const deployed = state.combat.soldiers.find(unit => unit.id === 'ally-general-1')!;
    assert.deepEqual({ x: deployed.x, y: deployed.y }, { x: swapped[0].x, y: swapped[0].y });
    assert.equal(state.combat.soldiers.find(unit => unit.id === 'enemy-general-1')?.hero, BATTLE_FORMATION.soldiers.find(unit => unit.id === 'enemy-general-1')?.hero);
  };
  state.action('start');
  state.action('arrange');
  state.action('slot-5');
  assert.equal(state.phase, 'running');
  assert.equal(state.selectedSlot, undefined);
  checkDeployment();
  for (let i = 0; i <= BATTLE_FORMATION.command!.timeLimit / COMBAT_STEP && !state.combat.result; i++) {
    if (state.combat.orderReady) state.action('order-shield');
    state.advance(1 / 60);
  }
  assert.ok(state.combat.result);
  state.action('retry');
  checkDeployment();
  state.action('pause');
  state.action('reset');
  assert.deepEqual(state.alliedGenerals, swapped);
  assert.equal(state.combat.soldiers.length, 0);
});
