import assert from 'node:assert/strict';
import test from 'node:test';
import { BRAWLER_EPISODE, StoryCombat } from '../src/story/episode.ts';
import { BRAWLER_HERO, BRAWLER_BOSS_TROOP_DAMAGE } from '../src/battle/combat/brawler-punch.ts';
import { BRAWLER_FIST_FLIGHT, advanceBrawlerFists, brawlerFistPoint, releaseBrawlerFist } from '../src/battle/combat/brawler-fist.ts';
import { BRAWLER_SLAM, BrawlerSlam } from '../src/story/brawler-slam.ts';
import { airborneLift, canEngage } from '../src/battle/combat/airborne.ts';
import { COMBAT_STEP } from '../src/battle/combat/config.ts';
import { damageAfterDefense } from '../src/battle/combat/damage.ts';
import { BattleRoster } from '../src/battle/combat/roster.ts';
import { CombatSimulation } from '../src/battle/combat/simulation.ts';
import { createBattleFormation } from '../src/battle/combat/formation.ts';
import { ChallengeCombat } from '../src/challenge/combat.ts';
import { PORTAL_ART } from '../src/story/assets.ts';
import type { Damage } from '../src/battle/combat/model.ts';

test('the lab uses the clean doctor first, separate zombie art second and the authored presentation atlases', () => {
  assert.match(PORTAL_ART.first, /scientist-form-2\.png$/);
  assert.match(PORTAL_ART.second, /scientist-form-1\.webp$/);
  assert.match(PORTAL_ART.doctorWalk, /walk-front/);
  assert.match(PORTAL_ART.doctorKneel, /kneel-front/);
  assert.match(PORTAL_ART.crushThrow, /crush-throw/);
});

const rng = () => .3;
const board = () => new BattleRoster({ soldiers: [], carts: { ally: { x: 360, y: 1440, radius: 38, maxHp: 200 } } }, rng);

test('a fire fist deals exactly one hit when the flight reaches the painted contact, never before or on a dodge', () => {
  const roster = board();
  const boss = roster.spawnStoryBoss({ storyBossForm: 1, hero: BRAWLER_HERO, x: 360, y: 800, troop: 'guard' }, { damage: 44 });
  const target = roster.spawnRecruit({ x: 360, y: 925, troop: 'guard', team: 'ally' }, 0);
  const fire = () => releaseBrawlerFist(boss, target, 0, { dirX: 0, dirY: 1 });
  const fist = fire(), fists = [fist], hits: Damage[] = [];
  assert.equal(fist.arrivesAt, BRAWLER_FIST_FLIGHT);
  assert.deepEqual(brawlerFistPoint(fist, 0), fist.origin);
  assert.notDeepEqual(brawlerFistPoint(fist, .04), fist.contact);
  advanceBrawlerFists(fists, roster, .04, hits);
  assert.equal(hits.length, 0);
  assert.deepEqual(brawlerFistPoint(fist, fist.arrivesAt), fist.contact);
  advanceBrawlerFists(fists, roster, fist.arrivesAt, hits);
  advanceBrawlerFists(fists, roster, .10, hits);
  assert.deepEqual(hits.map(hit => [hit.target.id, hit.amount, hit.brawlerPunch]), [[target.id, BRAWLER_BOSS_TROOP_DAMAGE, true]]);
  const dodged = fire(); target.x += 90;
  advanceBrawlerFists([dodged], roster, dodged.arrivesAt, hits);
  assert.equal(hits.length, 1);
});

test('slamming Brawler rejects ground melee at the drawn height, accepts ranged hits and can be hit on landing', () => {
  const roster = board();
  const boss = roster.spawnStoryBoss({ storyBossForm: 1, hero: BRAWLER_HERO, x: 360, y: 800, troop: 'guard' }, { damage: 44 });
  roster.recruitGeneral({ id: 'ally-hero', team: 'ally', x: 358, y: 1000 }, 'hero-liu-bei', 'guard', 0);
  const melee = roster.spawnRecruit({ x: 360, y: 920, team: 'ally', troop: 'guard' }, 0);
  const slam = new BrawlerSlam(); slam.begin(0); slam.prepare(boss, BRAWLER_SLAM.first, roster);
  const cast = slam.cast!;
  const mid = cast.launchAt + BRAWLER_SLAM.flight / 2;
  slam.prepare(boss, mid, roster);
  assert.equal(airborneLift(boss, mid), BRAWLER_SLAM.apex);
  assert.equal(canEngage(melee, boss), false);
  assert.equal(damageAfterDefense({ target: boss, kind: 'melee', amount: 10, team: 'ally' }, mid), 0);
  assert.equal(damageAfterDefense({ target: boss, kind: 'arrow', amount: 10, team: 'ally' }, mid), 10);
  slam.prepare(boss, cast.hitsAt, roster); slam.resolve(boss, cast.hitsAt, roster, []);
  assert.equal(airborneLift(boss, cast.hitsAt), 0);
  assert.equal(canEngage(melee, boss), true);
  assert.equal(damageAfterDefense({ target: boss, kind: 'melee', amount: 10, team: 'ally' }, cast.hitsAt), 10);
});

test('a recruited doctor casts blink and crush, but never a rift, in all three shared battle modes', () => {
  for (const mode of ['versus', 'challenge', 'story'] as const) {
    const combat = mode === 'versus' ? new CombatSimulation(createBattleFormation(rng, null, true), rng)
      : mode === 'challenge' ? new ChallengeCombat([], rng, true)
      : new StoryCombat([], rng, true, BRAWLER_EPISODE, []);
    const roster = combat['roster'];
    Object.assign(combat, { nextBatchAt: Infinity });
    for (const cart of Object.values(combat.carts)) cart.cannon = undefined;
    for (const commander of Object.values(combat.commanders ?? {})) commander.nextWaveAt = Infinity;
    roster.recruitGeneral({ id: 'doctor-test', team: 'ally', x: 360, y: 970 }, 'hero-scientist', 'archer', 0);
    const target = roster.spawnRecruit({ team: 'enemy', troop: 'guard', x: 360, y: 735, anchored: true }, 0, undefined, { maxHp: 9999 });
    target.readyAt = Infinity;
    const kinds = new Set<string>();
    for (let i = 0; i < 24 / COMBAT_STEP && !combat.result; i++) {
      combat.step();
      for (const impact of combat.impacts) if (impact.team === 'ally' && impact.targetId === target.id) kinds.add(impact.kind);
    }
    const doctor = roster.scientistRecruits[0];
    assert.ok(kinds.has('scientist-strike'), `${mode}: ${[...kinds]}`);
    assert.ok(kinds.has('scientist-crush'), mode);
    assert.ok(!kinds.has('scientist-rift') && !doctor.storyBossForm && !doctor.riftChanneling, mode);
    assert.equal(doctor.x, 360);
    assert.equal(doctor.y, 970);
  }
});
