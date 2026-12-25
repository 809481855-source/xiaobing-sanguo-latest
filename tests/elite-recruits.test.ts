import assert from 'node:assert/strict';
import test from 'node:test';
import { SOLDIERS, TEAMS } from '../src/battle/catalog.ts';
import { ELITE_RECRUIT, RECRUIT_STATS, TROOP_STATS } from '../src/battle/combat/config.ts';
import { applyDamage, hitY } from '../src/battle/combat/damage.ts';
import { createPlayerCombatSetup } from '../src/battle/combat/formation.ts';
import { BattleRoster } from '../src/battle/combat/roster.ts';
import { CombatSimulation } from '../src/battle/combat/simulation.ts';
import { ChallengeCombat } from '../src/challenge/combat.ts';
import { PASS, TOTAL_ENEMIES } from '../src/challenge/config.ts';
import { LAB_EPISODE, StoryCombat } from '../src/story/episode.ts';
import { BATTLE_FORMATION } from './fixtures/battle.ts';

const recruitHp = { cavalry: 192, archer: 126, lancer: 174, guard: 234 };
const regularHp = { cavalry: 504, archer: 330, lancer: 444, guard: 648 };

test('ordinary recruits have unchanged stats and never roll for elites', () => {
  const roster = new BattleRoster({ ...BATTLE_FORMATION, soldiers: [] }, () => assert.fail('ordinary recruitment should not roll for elites'));
  for (const team of TEAMS) for (const troop of SOLDIERS) {
    const unit = roster.spawnRecruit({ troop, team, x: 300, y: 800 }, 0);
    assert.equal(unit.troop, troop);
    assert.equal(unit.elite, undefined);
    assert.equal(unit.hp, recruitHp[troop]);
    assert.equal(unit.maxHp, recruitHp[troop]);
    assert.equal(TROOP_STATS[troop].maxHp, regularHp[troop]);
    assert.deepEqual(unit.stats, RECRUIT_STATS[troop]);
  }
});

test('only explicitly scheduled PvE enemies can be elites and keep their elite stats', () => {
  const roster = new BattleRoster({ ...createPlayerCombatSetup([]), allowEnemyEliteRecruits: true }, () => 0);
  const versus = new BattleRoster({ ...BATTLE_FORMATION, soldiers: [] }, () => 0);
  const spawn = { troop: 'archer', team: 'enemy', x: 300, y: 800 } as const;
  const tuning = { elite: true };
  assert.equal(versus.spawnRecruit(spawn, 0, undefined, tuning).elite, undefined);
  assert.equal(roster.spawnRecruit({ ...spawn, team: 'ally' }, 0, undefined, tuning).elite, undefined);
  assert.equal(roster.spawnRecruit(spawn, 0).elite, undefined);
  const elite = roster.spawnRecruit(spawn, 0, undefined, tuning);
  assert.equal(elite.elite, true);
  assert.equal(elite.hp, ELITE_RECRUIT.minHp);
  assert.equal(elite.stats.weapon.kind, 'melee');
  assert.equal(hitY(elite), elite.y - 19 * ELITE_RECRUIT.scale);
  assert.equal(roster.spawnRecruit(spawn, 0, undefined, tuning).elite, true,
    'a scheduled elite still spawns while the previous one is alive');
  applyDamage([{ target: elite, amount: 100, team: 'ally', kind: 'melee' }], [], [], [], 1, () => .5);
  assert.equal(elite.hp, 1000);
  applyDamage([{ target: elite, amount: 1000, team: 'ally', kind: 'melee' }], [], [], [], 2, () => .5);
  assert.equal(elite.hp, 0);
});

test('all three modes keep the same allied recruit wave; only challenge schedules an elite in these first batches', () => {
  const lineup = BATTLE_FORMATION.soldiers.filter(unit => unit.team === 'ally');
  for (const combat of [new CombatSimulation(BATTLE_FORMATION, () => 0), new ChallengeCombat(lineup, () => 0),
    new StoryCombat(lineup, () => 0, false, LAB_EPISODE, [])]) {
    while (combat.elapsed < PASS.firstWaveIn) combat.step();
    for (const team of TEAMS) {
      const recruits = combat.soldiers.filter(unit => unit.team === team && unit.recruitedAt !== undefined);
      const waveEnemies = combat instanceof ChallengeCombat && team === 'enemy';
      const planned = waveEnemies ? PASS.waves[0].batches[0] : BATTLE_FORMATION.command!.teams[team].wave;
      assert.deepEqual(recruits.map(unit => unit.troop), planned.map(unit => unit.troop));
      const elites = recruits.filter(unit => unit.elite);
      assert.equal(elites.length, waveEnemies && !(combat instanceof StoryCombat) ? 1 : 0);
      assert.ok(combat.soldiers.every(unit => !unit.hero || !unit.elite));
      for (const unit of recruits) {
        const stats = waveEnemies ? PASS.waves[0].troopStats[unit.troop] : { hp: recruitHp[unit.troop], damage: RECRUIT_STATS[unit.troop].damage };
        assert.equal(unit.maxHp, unit.elite ? Math.max(ELITE_RECRUIT.minHp, stats.hp) : stats.hp);
        assert.equal(unit.stats.damage, stats.damage);
      }
    }
  }
});

test('challenge spawns exactly 200 enemies, with one or two scheduled elites in every group of 50', () => {
  assert.equal(TOTAL_ENEMIES, 200);
  assert.equal(PASS.eliteGroupSize, 50);
  for (const [roll, expectedElites] of [[.01, 2], [.9, 1]]) {
    const combat = new ChallengeCombat([], () => roll);
    const waves = PASS.waves.map(() => 0);
    const spawns: boolean[] = [];
    while (!combat.allEnemiesReleased && !combat.result) {
      combat.step();
      if (combat.lastArrivalAt !== combat.elapsed) continue;
      for (const unit of combat.soldiers) {
        if (unit.team !== 'enemy' || unit.recruitedAt !== combat.elapsed) continue;
        waves[combat.waveNumber - 1]++;
        spawns.push(!!unit.elite);
        // Clear batches so this test isolates scheduling; real combat and the live cap are covered separately.
        unit.hp = 0;
        unit.fallAt = combat.elapsed;
      }
    }
    assert.ok(combat.allEnemiesReleased);
    assert.equal(combat.spawnedEnemies, 200);
    assert.deepEqual(waves, [50, 50, 50, 50]);
    assert.equal(spawns.length, 200);
    for (let i = 0; i < spawns.length; i += 50) {
      assert.equal(spawns.slice(i, i + 50).filter(Boolean).length, expectedElites);
    }
  }
});
