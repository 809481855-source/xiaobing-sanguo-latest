import assert from 'node:assert/strict';
import test from 'node:test';
import { COMBAT_STEP, ELITE_RECRUIT, RECRUIT_STATS, TROOP_STATS } from '../src/battle/combat/config.ts';
import { createBattleFormation } from '../src/battle/combat/formation.ts';
import { HERO_BASE_HP, HERO_TROOPS } from '../src/battle/combat/heroes.ts';
import { BattleRoster } from '../src/battle/combat/roster.ts';
import { CombatSimulation } from '../src/battle/combat/simulation.ts';
import type { SoldierSpawn } from '../src/battle/combat/model.ts';
import type { HeroSprite } from '../src/battle/catalog.ts';
import { ChallengeCombat } from '../src/challenge/combat.ts';
import { PASS, TOTAL_ENEMIES } from '../src/challenge/config.ts';
import { challengeLayout, drawChallengeHud } from '../src/challenge/hud.ts';
import { ChallengeState } from '../src/challenge/state.ts';

const troopTypes = ['guard', 'lancer', 'cavalry', 'archer'] as const;
const originalRecruitHp = { guard: 39, lancer: 29, cavalry: 32, archer: 21 };
const originalTroopHp = { guard: 108, lancer: 74, cavalry: 84, archer: 55 };
const deterministic = () => .5;

test('production carts start at 800 and both modes spawn the same doubled-health allied troops', () => {
  const setup = createBattleFormation(deterministic, null, true);
  const versus = new CombatSimulation(setup, deterministic);
  const challenge = new ChallengeCombat(setup.soldiers.filter(unit => unit.team === 'ally'), deterministic, true);
  assert.equal(versus.carts.enemy.hp, 800);
  assert.equal(versus.carts.enemy.maxHp, 800);
  assert.equal(challenge.carts.enemy, undefined);
  for (const combat of [versus, challenge]) {
    assert.equal(combat.timeLimit, 180);
    assert.equal(combat.carts.ally.hp, 800);
    assert.equal(combat.carts.ally.maxHp, 800);
    while (combat.elapsed < PASS.firstWaveIn) combat.step();
    assert.ok(!combat.soldiers.some(unit => unit.team === 'ally' && unit.hero), 'recruits arrive without a starting hero');
    for (const troop of troopTypes) {
      assert.equal(TROOP_STATS[troop].maxHp, 6 * originalTroopHp[troop]);
      assert.equal(RECRUIT_STATS[troop].maxHp, 6 * originalRecruitHp[troop]);
      const soldier = combat.soldiers.find(unit => unit.team === 'ally' && !unit.hero && unit.troop === troop)!;
      assert.equal(soldier.maxHp, 6 * originalRecruitHp[troop]);
      assert.equal(soldier.hp, soldier.maxHp);
      assert.equal(soldier.stats.moveSpeed, RECRUIT_STATS[troop].moveSpeed);
    }
  }
  for (const soldier of versus.soldiers.filter(unit => unit.team === 'enemy' && !unit.hero)) {
    assert.equal(soldier.maxHp, 6 * originalRecruitHp[soldier.troop]);
    assert.equal(soldier.stats.moveSpeed, RECRUIT_STATS[soldier.troop].moveSpeed);
  }
  const intruders = challenge.soldiers.filter(unit => unit.team === 'enemy');
  assert.equal(intruders.length, PASS.waves[0].batches[0].length);
});

test('each challenge wave spawns every troop type with its configured absolute HP, attack and move speed', () => {
  const lineup = createBattleFormation(deterministic).soldiers.filter(unit => unit.team === 'ally');
  const combat = new ChallengeCombat(lineup, deterministic);
  const seen = new Set<string>();
  let count = 0;
  while (!combat.result && !combat.allEnemiesReleased) {
    combat.step();
    if (combat.lastArrivalAt !== combat.elapsed) continue;
    for (const unit of combat.soldiers) {
      if (unit.team !== 'enemy' || unit.recruitedAt !== combat.elapsed) continue;
      const stats = PASS.waves[combat.waveNumber - 1].troopStats[unit.troop];
      const hp = unit.elite ? Math.max(stats.hp, ELITE_RECRUIT.minHp) : stats.hp;
      assert.equal(unit.maxHp, hp);
      assert.equal(unit.stats.maxHp, hp);
      assert.equal(unit.stats.damage, stats.damage);
      const speed = PASS.moveSpeedByTroop[unit.troop];
      assert.equal(unit.stats.moveSpeed, speed);
      assert.ok(unit.entry?.airdrop, 'challenge enemies start in the airdrop state');
      assert.equal(unit.entry.airdrop.startedAt, combat.elapsed);
      assert.ok(Math.abs(unit.y - unit.entry.startY) < 1e-8, 'descent starts before walking speed is applied');
      seen.add(`${combat.waveNumber}:${unit.troop}`);
      count++;
    }
  }
  assert.equal(seen.size, PASS.waves.length * troopTypes.length);
  assert.equal(count, TOTAL_ENEMIES);
});

test('each hero uses its own three-digit HP, not its troop type, on either side and through upgrades', () => {
  const setup = createBattleFormation(deterministic);
  const heroes = Object.keys(HERO_TROOPS) as HeroSprite[];
  const team = (side: 'ally' | 'enemy'): SoldierSpawn[] => heroes.map((hero, i) => ({
    hero, troop: HERO_TROOPS[hero], team: side, id: `${side}-${hero}`, x: 100 + 40 * i, y: side === 'ally' ? 1000 : 550,
  }));
  const roster = new BattleRoster({ carts: setup.carts, soldiers: [...team('ally'), ...team('enemy')] }, deterministic);
  assert.equal(new Set(Object.values(HERO_BASE_HP)).size, heroes.length);
  assert.ok(HERO_BASE_HP['hero-zhang-fei'] > HERO_BASE_HP['hero-liu-bei']);
  assert.ok(HERO_BASE_HP['hero-guan-yu'] > HERO_BASE_HP['hero-zhuge-liang']);
  for (const unit of roster.soldiers) {
    assert.equal(unit.hp, HERO_BASE_HP[unit.hero!]);
    assert.equal(unit.maxHp, unit.hp);
    for (let level = 2; level <= 5; level++) {
      assert.equal(roster.upgradeGeneral(unit.team, unit.id, unit.hero!, level, 0), true);
      assert.ok(unit.maxHp >= 100 && unit.maxHp <= 999);
      assert.equal(unit.hp, unit.maxHp);
    }
  }
});

test('challenge countdown starts at 03:00, freezes on pause, fails on timeout and resets on retry', () => {
  class UnfinishedChallenge extends ChallengeCombat {
    protected override beforeAttacks() {} // Simulate a wave that has not cleared by the deadline.
  }
  const state = new ChallengeState(deterministic);
  state.combat = new UnfinishedChallenge(state.lineup, deterministic);
  state.action('start');
  const labels = new Map<string, { x: number; y: number }>();
  const noop = () => {};
  const ctx = new Proxy({
    fillText: (label: string, x: number, y: number) => labels.set(label, { x, y }),
    createLinearGradient: () => ({ addColorStop: noop }),
  }, { get: (target, key) => Reflect.get(target, key) ?? noop }) as unknown as CanvasRenderingContext2D;
  const view = { width: 390, height: 844, dpr: 1 };
  const render = () => { labels.clear(); drawChallengeHud(ctx, {}, view, state); };
  render();
  const { header, bar, clock, scale } = challengeLayout(view, state);
  assert.deepEqual(labels.get('03:00'), clock);
  assert.ok(clock.x - 55 * scale > header.x + header.w && clock.x + 55 * scale < view.width && clock.y + 16 * scale < bar.y);
  for (let i = 0; i < 719; i++) state.advance(.25);
  for (let i = 0; i < 14; i++) state.advance(COMBAT_STEP);
  assert.equal(state.phase, 'running');
  assert.ok(state.elapsed < 180);
  state.action('pause');
  state.advance(.25);
  assert.equal(state.phase, 'paused');
  render();
  assert.ok(labels.has('00:01'));
  state.action('resume');
  state.advance(COMBAT_STEP);
  assert.equal(state.elapsed, 180);
  assert.equal(state.phase, 'lost');
  assert.equal(state.combat.carts.ally.hp, 800);
  render();
  assert.ok(labels.has('闯关超时'));
  state.advance(.25);
  assert.equal(state.elapsed, 180);
  state.action('retry');
  assert.equal(state.elapsed, 0);
  render();
  assert.ok(labels.has('03:00'));
});
