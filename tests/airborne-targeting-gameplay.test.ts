import assert from 'node:assert/strict';
import test from 'node:test';
import { BattleRoster } from '../src/battle/combat/roster.ts';
import { CombatSimulation } from '../src/battle/combat/simulation.ts';
import { createBattleFormation } from '../src/battle/combat/formation.ts';
import { squadAssignments } from '../src/battle/combat/squad-tactics.ts';
import { ChallengeCombat } from '../src/challenge/combat.ts';
import { StoryCombat, LAB_EPISODE } from '../src/story/episode.ts';
import { BATTLE_FORMATION } from './fixtures/battle.ts';

test('flying lanterns and cavalry on both teams actually damage airborne lanterns in all modes', () => {
  for (const mode of ['versus', 'challenge', 'story'] as const) for (const team of ['ally', 'enemy'] as const)
    for (const troop of ['archer', 'cavalry'] as const) {
      const formation = createBattleFormation(() => .5, null);
      const sim = mode === 'versus' ? new CombatSimulation({ ...formation, soldiers: [], deploymentTime: 0,
        generalInterval: undefined, command: undefined,
        carts: { ally: { ...formation.carts.ally, cannon: undefined }, enemy: { ...formation.carts.enemy, cannon: undefined } } }, () => .5)
        : mode === 'challenge' ? new ChallengeCombat([], () => .5)
        : new StoryCombat([], () => .5, false, LAB_EPISODE, []);
      if (sim.commanders?.ally) {
        sim.commanders.ally.nextWaveAt = Infinity;
        if (sim.commanders.ally.lord) sim.commanders.ally.lord.nextSwordAt = Infinity;
      }
      if (sim.commanders?.enemy) {
        sim.commanders.enemy.nextWaveAt = Infinity;
        if (sim.commanders.enemy.lord) sim.commanders.enemy.lord.nextSwordAt = Infinity;
      }
      if (sim.carts.ally) sim.carts.ally.cannon = undefined;
      if (sim.carts.enemy) sim.carts.enemy.cannon = undefined;
      const roster = (sim as unknown as { roster: BattleRoster }).roster;
      const enemy = team === 'ally' ? 'enemy' : 'ally';
      const victim = roster.spawnRecruit({ team: enemy, troop: 'archer', x: 360, y: 700, anchored: true }, 0);
      const attacker = roster.spawnRecruit({ team, troop, x: 360, y: 735 }, 0);
      victim.hp = victim.maxHp = 1000; victim.readyAt = Infinity;
      assert.equal(victim.recruitKind, 'troop2'); assert.equal(victim.airborne, true);
      if (troop === 'archer') { assert.equal(attacker.recruitKind, 'troop2'); assert.equal(attacker.airborne, true); }
      for (let i = 0; i < 150; i++) sim.step();
      assert.ok(victim.hp < 1000, `${mode} ${team} ${troop} failed to damage enemy lantern`);
    }
});

test('cavalry can reserve nearby airborne opponents while ordinary melee cannot', () => {
  for (const team of ['ally', 'enemy'] as const) {
    const other = team === 'ally' ? 'enemy' : 'ally';
    const roster = new BattleRoster({ soldiers: [
      { id: 'rider', team, troop: 'cavalry', x: 360, y: 700 },
      { id: 'guard', team, troop: 'guard', x: 420, y: 700 },
      { id: 'air', team: other, troop: 'archer', x: 360, y: 670, airborne: true },
      { id: 'ground', team: other, troop: 'guard', x: 435, y: 670 },
    ], carts: { ally: { ...BATTLE_FORMATION.carts.ally, cannon: undefined }, enemy: { ...BATTLE_FORMATION.carts.enemy, cannon: undefined } } }, () => .5);
    const [rider, guard, air, ground] = roster.soldiers;
    const assignment = squadAssignments(roster);
    assert.equal(assignment.get(rider), air);
    assert.equal(assignment.get(guard), ground);
  }
});
