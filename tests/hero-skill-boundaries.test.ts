import assert from 'node:assert/strict';
import test from 'node:test';
import { CAO_ULTIMATE } from '../src/battle/combat/cao-cao-ultimate.ts';
import { ARENA, COMBAT_STEP } from '../src/battle/combat/config.ts';
import { createBattleFormation } from '../src/battle/combat/formation.ts';
import { HERO_ULTIMATE_RULES } from '../src/battle/combat/hero-ultimate.ts';
import type { CombatBoard, SoldierSpawn } from '../src/battle/combat/model.ts';
import type { BattleRoster } from '../src/battle/combat/roster.ts';
import { CombatSimulation } from '../src/battle/combat/simulation.ts';
import { resolveHeroUltimates } from '../src/battle/combat/ultimate-runtime.ts';
import { ChallengeCombat } from '../src/challenge/combat.ts';
import { LAB_EPISODE, StoryCombat } from '../src/story/episode.ts';

const cao = { id: 'cao', hero: 'hero-cao-cao', team: 'ally', troop: 'cavalry', x: 360, y: 1090 } as const satisfies SoldierSpawn;
const zhang = { id: 'zhang', hero: 'hero-zhang-fei', team: 'ally', troop: 'lancer', x: 440, y: 1090 } as const satisfies SoldierSpawn;
const target = { id: 'target', team: 'enemy', troop: 'guard', x: 405, y: 950, anchored: true, maxHp: 4000 } as const satisfies SoldierSpawn;
const cannonless = createBattleFormation(() => .5).carts;
const carts = { ally: { ...cannonless.ally, cannon: undefined }, enemy: { ...cannonless.enemy, cannon: undefined } };

function deployFixture(roster: BattleRoster) {
  for (const spawn of [cao, zhang]) assert(roster.recruitGeneral(spawn, spawn.hero, spawn.troop, 0));
  roster.spawnRecruit(target, 0, undefined, { moveSpeed: 0, maxHp: target.maxHp });
}

class ChallengeFixture extends ChallengeCombat {
  constructor() { super([], () => .5); deployFixture(this.roster); }
  protected override beforeAttacks() {} // Isolate one fixed target; retain all shared combat phases.
}

class StoryFixture extends StoryCombat {
  constructor() { super([], () => .5, false, LAB_EPISODE, []); deployFixture(this.roster); }
  protected override beforeAttacks() {} // No scenario arrivals during the scripted skill exchange.
}

const modes = {
  versus: () => new CombatSimulation({ soldiers: [cao, zhang, target], carts }, () => .5),
  challenge: () => new ChallengeFixture(),
  story: () => new StoryFixture(),
};

for (const [mode, makeCombat] of Object.entries(modes)) {
  test(`${mode}: ordinary hits leave CD unchanged; a Cao cast neither stalls Zhang's channel nor changes cooldown from its detached wave`, () => {
    const combat = makeCombat();
    const caster = combat.soldiers.find(unit => unit.hero === cao.hero)!;
    const channeler = combat.soldiers.find(unit => unit.hero === zhang.hero)!;
    const foe = combat.soldiers.find(unit => unit.team === 'enemy')!;
    channeler.readyAt = foe.readyAt = Infinity;
    for (const cart of Object.values(combat.carts)) if (cart?.cannon) cart.cannon.readyAt = Infinity;

    assert.equal(combat.actHeroUltimate(caster.id), false);
    for (let i = 0; i < 120 && !caster.heroUltimate; i++) combat.step();
    assert(caster.heroUltimate); const initialDeadline = caster.heroUltimate.cooldownReadyAt;
    for (let i = 0; i < 300 && !combat.impacts.some(hit => hit.targetId === foe.id && !hit.caoUltimate); i++) combat.step();
    assert(combat.impacts.some(hit => hit.targetId === foe.id && !hit.caoUltimate));
    assert.equal(caster.heroUltimate?.cooldownReadyAt, initialDeadline);
    assert.equal(combat.actHeroUltimate(caster.id), false);

    // Set readiness to isolate the separate release and channel timing checks.
    caster.readyAt = Infinity;
    caster.heroUltimate!.cooldownReadyAt = combat.elapsed;
    channeler.readyAt = combat.elapsed;
    assert(combat.actHeroUltimate(caster.id));
    assert.equal(combat.actHeroUltimate(caster.id), false);
    const deadline = caster.heroUltimate!.cooldownReadyAt;
    const due = caster.heroUltimate!.cast!.releaseAt;
    for (let i = 0; i < 120 && combat.elapsed + COMBAT_STEP < due - 1e-8; i++) combat.step();
    assert(channeler.thunderCast, 'an ordinary skill from a second hero starts during the ultimate windup');
    assert.equal(combat.caoWaves.length, 0);
    assert(caster.heroUltimate?.cast);
    combat.step();
    assert.equal(caster.heroUltimate?.cast, undefined);
    assert.equal(combat.caoWaves.length, 1);
    assert(channeler.thunderCast, 'ultimate release does not cancel the ordinary channel');
    assert(Math.abs(combat.caoWaves[0].startedAt - Math.ceil((due - 1e-8) / COMBAT_STEP) * COMBAT_STEP) < 1e-8);

    for (let i = 0; i < 120 && !combat.impacts.some(hit => hit.caoUltimate); i++) combat.step();
    assert.equal(combat.impacts.filter(hit => hit.targetId === foe.id && hit.caoUltimate).length, 1);
    assert.equal(caster.heroUltimate?.cooldownReadyAt, deadline, 'the detached ultimate hit does not change CD');
    assert.equal(channeler.heroUltimate, undefined);
    assert.equal(combat.tornadoes.length, 0);
    assert.equal(combat.zhouStrikes.length, 0);

    if (mode === 'versus') {
      const snapshot = structuredClone(combat);
      assert.deepEqual(snapshot.caoWaves, combat.caoWaves);
      assert.deepEqual(snapshot.projectiles, combat.projectiles);
      assert.equal(Object.hasOwn(snapshot, 'heroUltimateRules'), false);
    }
  });
}

test('idle ultimate runtime does no detached hit work and needs only the existing ally pass when rules are on', () => {
  let teamReads = 0;
  const board = new Proxy({ teams: { ally: [], enemy: [] } }, {
    get(target, key, receiver) {
      assert.equal(key, 'teams', 'idle ultimate processing must not query spatial/entity data');
      teamReads++;
      return Reflect.get(target, key, receiver);
    },
  }) as CombatBoard;
  const frame = { tornadoes: [], caoWaves: [], zhouStrikes: [], impacts: [], deaths: [], shellMisses: [] };
  const unexpected = () => assert.fail('idle ultimate processing must not use RNG, intercept or apply damage');
  for (let i = 1; i <= 600; i++) resolveHeroUltimates(board, frame, undefined, i * COMBAT_STEP, ARENA, unexpected, unexpected, unexpected);
  assert.equal(teamReads, 0);
  for (let i = 1; i <= 600; i++) resolveHeroUltimates(board, frame, HERO_ULTIMATE_RULES, i * COMBAT_STEP, ARENA, unexpected, unexpected, unexpected);
  assert.equal(teamReads, 600);
  assert(Object.values(frame).every(events => events.length === 0));
});
