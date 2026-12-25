import assert from 'node:assert/strict';
import test from 'node:test';
import { COMBAT_STEP } from '../src/battle/combat/config.ts';
import { applyDamage } from '../src/battle/combat/damage.ts';
import { createBattleFormation } from '../src/battle/combat/formation.ts';
import { FIELD_ORDERS, FIRST_LEVEL, ORDER_SHIELD, ORDER_VOLLEY } from '../src/battle/combat/level.ts';
import type { FieldOrder } from '../src/battle/combat/level.ts';
import { CombatSimulation } from '../src/battle/combat/simulation.ts';
import { battleLayout } from '../src/battle/layout.ts';
import { BattleState } from '../src/battle/state.ts';

function random(seed: number) {
  let n = seed >>> 0;
  return () => { n = (n * 1664525 + 1013904223) >>> 0; return n / 2 ** 32; };
}
const create = (seed: number) => new CombatSimulation(createBattleFormation(random(seed), FIRST_LEVEL), random(seed * 0x9e3779b9));
function through(combat: CombatSimulation, seconds: number) {
  while (!combat.result && combat.elapsed + 1e-8 < seconds) combat.step();
}
function measure(seed: number, order: FieldOrder) {
  const combat = create(seed);
  let firstHit: number | undefined, firstCartHit: number | undefined;
  while (!combat.result) {
    combat.step();
    if (combat.orderReady) combat.chooseOrder(order);
    firstHit ??= combat.impacts[0]?.at;
    firstCartHit ??= combat.impacts.find(hit => hit.target === 'cart')?.at;
  }
  return { phase: combat.result, time: combat.elapsed, firstHit, firstCartHit,
    hp: [combat.carts.ally.hp, combat.carts.enemy.hp], order: combat.fieldOrder?.id };
}

test('the scripted prototype settles at its limit and most seeded rounds make cart progress', () => {
  let fightsWithCartDamage = 0;
  for (let i = 0; i < 24; i++) {
    const seed = 101 + 179 * i;
    const order = FIELD_ORDERS[i % FIELD_ORDERS.length].id;
    const result = measure(seed, order);
    assert.ok(result.firstHit !== undefined && result.firstHit >= 3 && result.firstHit <= 5, `late first hit: ${seed}`);
    if (result.firstCartHit !== undefined) fightsWithCartDamage++;
    else assert.equal(result.phase, 'draw', `an untouched stalemate must settle as a draw: ${seed}`);
    assert.ok(result.time <= 180);
    assert.equal(result.order, order);
  }
  // Slower marches leave less of the same 180-second limit for fighting at the carts.
  assert.ok(fightsWithCartDamage >= 16, 'at least two thirds of seeded matches still damage a cart');
});

test('a siege window earns an actual shell against the opposing cart, never an instant HP deduction', () => {
  const sim = create(101);
  assert.equal(sim.waveNumber, 0);
  through(sim, 6);
  assert.equal(sim.waveNumber, 1);
  const opponent = sim.carts.enemy;
  const beforeSiege = opponent.hp;
  assert.equal(sim.lastSiege, undefined);
  assert.equal(sim.upcomingWave, FIRST_LEVEL.waves[1]);
  // Force an uncontested advance so this test doesn't rely on the new HP taking exactly as many hits as before.
  for (const unit of sim.soldiers.filter(unit => unit.recruitedAt !== undefined)) {
    if (unit.team === 'enemy') unit.hp = 0;
    else { unit.x = 150; unit.y = 830; unit.entry = undefined; }
  }
  for (let i = 0; i < 240 && !sim.lastSiege; i++) sim.step();
  assert.equal(sim.lastSiege?.team, 'ally');
  assert.ok(sim.projectiles.some(shot => shot.targetId === 'cart-enemy' && shot.kind === 'shell' && shot.flight));
  assert.equal(opponent.hp, beforeSiege);
  through(sim, 10.5);
  assert.ok(opponent.hp < beforeSiege);
  through(sim, 15);
  assert.equal(sim.waveNumber, 2);
});

test('the tactics overlay freezes the clock and accepts one choice per round', () => {
  const state = new BattleState(createBattleFormation(() => .5, FIRST_LEVEL), () => () => .5);
  state.action('order-flank');
  state.action('start');
  state.action('order-shield');
  assert.equal(state.combat.fieldOrder, undefined);
  for (let i = 0; i < 1100 && !state.combat.orderReady; i++) state.advance(COMBAT_STEP);
  assert.equal(state.phase, 'tactics');
  const frozen = state.elapsed;
  state.advance(8);
  state.action('resume');
  assert.equal(state.elapsed, frozen);
  assert.equal(state.phase, 'tactics');
  const before = state.combat.livingRecruits('ally');
  state.action('order-flank');
  assert.equal(state.phase, 'running');
  assert.equal(state.combat.fieldOrder?.id, 'flank');
  assert.equal(state.combat.livingRecruits('ally'), before + 3);
  state.action('order-volley');
  assert.equal(state.combat.orderVolley, undefined);
  state.action('pause');
  state.action('reset');
  state.action('start');
  assert.equal(state.combat.fieldOrder, undefined);
  assert.equal(state.combat.waveNumber, 0);
});

test('a real area volley damages only enemies inside its warning circle, while the shield reduces actual damage', () => {
  const sim = create(459);
  through(sim, 15.25);
  assert.ok(sim.chooseOrder('volley'));
  const mark = sim.orderVolley!;
  const [inside, outside] = sim.soldiers.filter(unit => unit.hp && unit.team === 'enemy');
  const friendly = sim.soldiers.find(unit => unit.hp && unit.team === 'ally')!;
  for (const [unit, distance] of [[inside, 0], [outside, ORDER_VOLLEY.radius + 70], [friendly, 15]] as const) {
    unit.x = mark.x + distance;
    unit.y = mark.y;
    unit.readyAt = Infinity;
  }
  through(sim, mark.fireAt - .1);
  assert.equal(mark.resolved, false);
  through(sim, mark.fireAt);
  assert.equal(mark.resolved, true);
  const hits = sim.impacts.filter(hit => hit.at === sim.elapsed && hit.kind === 'wave' && !hit.style);
  assert.ok(hits.some(hit => hit.targetId === inside.id));
  assert.ok(hits.every(hit => hit.targetId !== outside.id && hit.targetId !== friendly.id));

  const shield = create(459);
  through(shield, 15.25);
  assert.ok(shield.chooseOrder('shield'));
  const ward = shield.soldiers.find(unit => unit.shieldUntil !== undefined)!;
  assert.equal(ward.shieldUntil, shield.elapsed + ORDER_SHIELD.duration);
  const health = ward.hp;
  applyDamage([{ target: ward, amount: 20, team: 'enemy', kind: 'melee' }], shield.impacts, shield.deaths, shield.shellMisses, shield.elapsed, () => .5);
  assert.equal(health - ward.hp, 9);
});

test('different orders make different interventions in the same seeded battle', () => {
  const volley = create(459), shield = create(459);
  through(volley, 15.25);
  through(shield, 15.25);
  assert.deepEqual(volley.soldiers.map(unit => unit.hp), shield.soldiers.map(unit => unit.hp));
  assert.ok(volley.chooseOrder('volley'));
  assert.ok(shield.chooseOrder('shield'));
  const blast = volley.orderVolley!;
  through(volley, blast.fireAt);
  through(shield, blast.fireAt);
  assert.equal(blast.resolved, true);
  assert.ok(volley.impacts.some(hit => hit.kind === 'wave' && !hit.style && hit.at === volley.elapsed));
  assert.equal(shield.orderVolley, undefined);
  assert.ok(shield.soldiers.some(unit => unit.hp && unit.shieldUntil && unit.shieldUntil > shield.elapsed));
});

test('order controls are separate and fit inside safe areas on narrow screens', () => {
  for (const [width, height] of [[280, 620], [360, 640], [430, 952]]) {
    const insets = { top: 48, bottom: 28, left: 10, right: 10 };
    const layout = battleLayout({ width, height, dpr: 2, insets, capsule: {x: width - 92, y: 46, w: 80, h: 31} });
    const controls = layout.controls('tactics');
    assert.deepEqual(controls.map(ctl => ctl.action), ['order-flank','order-volley','order-shield']);
    for (const [index, { rect }] of controls.entries()) {
      assert.ok(rect.x >= insets.left && rect.x + rect.w <= width - insets.right);
      assert.ok(rect.y >= insets.top && rect.y + rect.h <= height - insets.bottom && rect.h >= 48);
      if (index > 0) assert.ok(rect.y >= controls[index - 1].rect.y + controls[index - 1].rect.h);
    }
  }
});
