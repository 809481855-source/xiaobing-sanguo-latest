import assert from 'node:assert/strict';
import test from 'node:test';
import { DESIGN } from '../src/battle/art.ts';
import { COMBAT_STEP, RECRUIT_ENTRY, RECRUIT_STATS, TROOP_FALL_TIME } from '../src/battle/combat/config.ts';
import { BATTLE_FORMATION } from './fixtures/battle.ts';
import { COMMANDERS, GENERAL_SLOTS } from '../src/battle/combat/formation.ts';
import { CombatSimulation } from '../src/battle/combat/simulation.ts';
import type { Formation } from '../src/battle/combat/simulation.ts';
import { BattleState } from '../src/battle/state.ts';

const teams = ['ally', 'enemy'] as const;
const turn = (sim: CombatSimulation, duration: number) => {
  for (let i = 0; i < Math.round(duration / COMBAT_STEP); i++) sim.step();
};

test('general slots use each PSD formation and their exact deployment anchors', () => {
  const expectedX = [11, 135, 295, 463, 587];
  for (const team of teams) {
    const slots = GENERAL_SLOTS.filter(slot => slot.team === team);
    const outer = team === 'ally' ? 1151 : 401;
    const center = team === 'ally' ? 1067 : 417;
    assert.deepEqual(slots.map(slot => slot.number), [1, 2, 3, 4, 5]);
    assert.deepEqual(slots.map(({ rect }) => rect), expectedX.map((x, index) => ({
      x, y: index === 2 ? center : outer, w: 129, h: 86,
    })));
    for (const slot of slots) {
      const spawn = BATTLE_FORMATION.soldiers.find(unit => unit.id === slot.id);
      assert.ok(spawn?.hero);
      assert.equal(spawn.x, slot.rect.x + 64.5);
      assert.equal(spawn.y, slot.rect.y + 43);
    }
  }
  assert.equal(BATTLE_FORMATION.generalInterval, 2);
});

test('default battle keeps both sides recruiting in real time without stages or an order prompt', () => {
  const state = new BattleState(undefined, () => () => .5);
  assert.equal(state.level, undefined);
  state.action('start');
  const advanceTo = (seconds: number) => {
    while (state.elapsed + 1e-8 < seconds) {
      assert.equal(state.phase, 'running');
      state.advance(COMBAT_STEP);
    }
  };
  for (const at of [COMMANDERS.ally.firstWaveAt, COMMANDERS.ally.firstWaveAt + COMMANDERS.ally.waveInterval]) {
    advanceTo(at);
    for (const team of teams) {
      const spawned = state.combat.soldiers.filter(unit => unit.team === team && Math.abs((unit.recruitedAt ?? -1) - at) < 1e-8);
      assert.equal(spawned.length, COMMANDERS[team].wave.length);
    }
  }
  advanceTo(12.65);
  assert.equal(state.phase, 'running');
  assert.equal(state.combat.waveNumber, 0);
  assert.equal(state.combat.orderReady, false);
  assert.equal(state.combat.lastSiege, undefined);
  for (const team of teams) assert.ok((state.combat.commanders?.[team].wave?.at ?? 0) >= COMMANDERS[team].firstWaveAt + COMMANDERS[team].waveInterval - 1e-8);
  const generals = state.combat.soldiers.filter(unit => unit.hero);
  assert.equal(generals.length, 10);
  assert.ok(generals.every(general => general.strikeUntil > 0), 'all ten default slots fire, including the back row');
});

test('both lords field repeated waves, capped individually, reaching mass combat', () => {
  const sim = new CombatSimulation(BATTLE_FORMATION, () => .5);
  turn(sim, .9);
  assert.equal(sim.soldiers.length, 2);
  turn(sim, .1);
  for (const team of teams) {
    const wave = sim.soldiers.filter(unit => unit.team === team && unit.recruitedAt !== undefined);
    assert.equal(wave.length, 6);
    assert.ok(wave.every(unit => unit.stats === RECRUIT_STATS[unit.troop]));
    assert.ok(wave.every(unit => unit.entry && (team === 'ally' ? unit.y > DESIGN.height : unit.y < 0)));
  }
  const firstIds = new Set(sim.soldiers.map(unit => unit.id));
  let peak = 0;
  let recruitsEngaged = false;
  for (let i = 0; i < BATTLE_FORMATION.command!.timeLimit / COMBAT_STEP && !sim.result; i++) {
    sim.step();
    for (const team of teams) assert.ok(sim.livingRecruits(team) <= COMMANDERS[team].maxAlive);
    peak = Math.max(peak, sim.livingRecruits('ally') + sim.livingRecruits('enemy'));
    recruitsEngaged ||= sim.swings.some(swing => !swing.general) ||
      sim.impacts.some(hit => hit.targetId.startsWith('recruit-'));
  }
  for (const team of teams) {
    assert.ok(sim.soldiers.some(unit => unit.team === team && !firstIds.has(unit.id)));
    assert.ok(sim.commanders?.[team].wave && sim.commanders[team].wave.at > COMMANDERS[team].waveInterval);
  }
  assert.ok(peak >= 18);
  assert.ok(sim.result);
  assert.ok(recruitsEngaged, 'repeat reinforcements enter combat');
});

test('a cleared field waits for the next wave and expired recruits are reclaimed', () => {
  const sim = new CombatSimulation({ ...BATTLE_FORMATION, soldiers: [] });
  turn(sim, .45);
  assert.equal(sim.result, undefined);
  assert.equal(sim.soldiers.length, 0);
  turn(sim, .55);
  assert.equal(sim.soldiers.length, 12);
  const oldIds = sim.soldiers.map(unit => unit.id);
  for (const unit of sim.soldiers) { unit.hp = 0; unit.fallAt = sim.elapsed; }
  turn(sim, TROOP_FALL_TIME / 2);
  assert.equal(sim.soldiers.length, 12);
  turn(sim, TROOP_FALL_TIME / 2 + .05);
  assert.equal(sim.soldiers.length, 0);
  assert.equal(sim.result, undefined);
  turn(sim, COMMANDERS.ally.waveInterval);
  assert.ok(sim.livingRecruits('ally') > 0 && sim.livingRecruits('enemy') > 0);
  assert.ok(sim.soldiers.every(unit => !oldIds.includes(unit.id)));
});

test('pause freezes order timers and a destroyed cart stops both sides with a settled result', () => {
  const state = new BattleState();
  state.action('start');
  for (let i = 0; i < 4; i++) state.advance(.25);
  const { combat } = state;
  state.action('pause');
  const frozen = structuredClone(combat.commanders);
  state.advance(.25);
  assert.equal(combat.elapsed, 1);
  assert.deepEqual(combat.commanders, frozen);
  state.action('resume');
  combat.carts.enemy.hp = 0;
  const count = combat.soldiers.length;
  turn(combat, 5);
  assert.equal(combat.result, 'won');
  assert.equal(combat.soldiers.length, count);
  assert.deepEqual(combat.commanders, frozen);
});


test('recruits enter from random rear positions, each troop marches at its configured speed, and archers enter in the rear rank', () => {
  const simWith = (random: () => number) => {
    const command = BATTLE_FORMATION.command!;
    const combat = new CombatSimulation({
      ...BATTLE_FORMATION, soldiers: [], carts: {
        ally: { ...BATTLE_FORMATION.carts.ally, cannon: undefined }, enemy: { ...BATTLE_FORMATION.carts.enemy, cannon: undefined },
      }, command: {
        ...command,
        teams: {
          ally: { ...COMMANDERS.ally, waveInterval: 30 },
          enemy: { ...COMMANDERS.enemy, waveInterval: 30 },
        },
      },
    }, random);
    return combat;
  };
  const first = simWith(() => .25), other = simWith(() => .75);
  turn(first, .95);
  turn(other, .95);
  assert.ok(first.soldiers.every((unit, index) => unit.x !== other.soldiers[index].x && unit.y !== other.soldiers[index].y));
  const formation = first.soldiers.map(unit => ({ unit, y: unit.y }));
  turn(first, 1);
  for (const { unit, y } of formation) {
    assert.ok(unit.entry && !unit.entry.merged && !unit.targetId);
    const speed = RECRUIT_STATS[unit.troop].moveSpeed;
    assert.ok(Math.abs(Math.abs(y - unit.y) - speed) < 1e-7);
    const rank = RECRUIT_ENTRY[unit.team];
    assert.equal(unit.entry.destination.y, unit.troop === 'archer' ? rank.rearY : rank.frontY);
  }
  const entered = new Map<string, number>();
  const ticksToEnter = Math.max(...formation.map(({ unit }) => {
    const { mergeY, destination } = unit.entry!;
    const distance = Math.abs(mergeY - unit.y) + Math.hypot(destination.x - unit.x, destination.y - mergeY);
    return Math.ceil(distance / (RECRUIT_STATS[unit.troop].moveSpeed * COMBAT_STEP)) + 2;
  }));
  for (let i = 0; i < ticksToEnter && entered.size < formation.length; i++) {
    first.step();
    for (const { unit } of formation) {
      if (unit.enteredAt === first.elapsed) entered.set(unit.id, unit.y);
    }
  }
  for (const team of teams) {
    const rank = RECRUIT_ENTRY[team];
    const own = formation.map(item => item.unit).filter(unit => unit.team === team);
    assert.ok(own.every(unit => entered.has(unit.id)));
    for (const unit of own) {
      const expected = unit.troop === 'archer' ? rank.rearY : rank.frontY;
      assert.ok(Math.abs(entered.get(unit.id)! - expected) < 12);
    }
  }
});
