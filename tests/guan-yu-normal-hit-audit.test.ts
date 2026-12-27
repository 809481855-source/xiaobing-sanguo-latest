import assert from 'node:assert/strict';
import test from 'node:test';
import type { Team } from '../src/battle/catalog.ts';
import { COMBAT_STEP } from '../src/battle/combat/config.ts';
import { hitY } from '../src/battle/combat/damage.ts';
import { heroCastSocket, heroVisualCastSocket } from '../src/battle/combat/hero-skill-origin.ts';
import { HERO_SKILLS } from '../src/battle/combat/hero-skill-rules.ts';
import type { CombatCore } from '../src/battle/combat/core.ts';
import type { Impact, Pos, Soldier } from '../src/battle/combat/model.ts';
import { JADE_DOUBLE_SLASH } from '../src/battle/combat/normal-skills/guan-yu.ts';
import { CombatSimulation } from '../src/battle/combat/simulation.ts';
import { heroWavePose } from '../src/battle/hero-cast-fx.ts';
import { ChallengeCombat } from '../src/challenge/combat.ts';
import { LAB_EPISODE, StoryCombat } from '../src/story/episode.ts';
import { BATTLE_FORMATION } from './fixtures/battle.ts';

const carts = { ally: { ...BATTLE_FORMATION.carts.ally, cannon: undefined },
  enemy: { ...BATTLE_FORMATION.carts.enemy, cannon: undefined } };
class ChallengeFixture extends ChallengeCombat {
  constructor() { super([], () => .99); }
  protected override beforeAttacks() {} // Isolate positioning in the actual shared combat loop.
}
class StoryFixture extends StoryCombat {
  constructor() { super([], () => .99, false, LAB_EPISODE, []); }
  protected override beforeAttacks() {}
}
const modes = { versus: () => new CombatSimulation({ carts, soldiers: [] }, () => .99),
  challenge: () => new ChallengeFixture(), story: () => new StoryFixture() };
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-8, `${a} does not match ${b}`);

function fixture(combat: CombatCore) {
  const point = { x: 360, y: 900 };
  const spawn = (at: Pos, team: Team = 'enemy', maxHp = 10000) => {
    const unit = combat['roster'].spawnRecruit({ ...at, team, troop: 'guard', maxHp, anchored: true }, 0);
    unit.stats = { ...unit.stats, moveSpeed: 0 };
    unit.readyAt = Infinity;
    return unit;
  };
  const caster = combat['roster'].spawnRecruit({ ...point, team: 'ally', hero: 'hero-guan-yu', troop: 'lancer' }, 0);
  caster.stats = { ...caster.stats, moveSpeed: 0 };
  for (const cart of Object.values(combat.carts)) if (cart?.cannon) cart.cannon.readyAt = Infinity;
  if (combat.commanders?.ally) combat.commanders.ally.nextWaveAt = Infinity;
  return { caster, spawn, point };
}

function observeCast(combat: CombatCore, caster: Soldier) {
  const shots: { stage: string; at: number; targetId: string; limit: number }[] = [];
  const hits: Impact[] = [];
  const energy: number[] = [];
  for (let i = 0; i < 90; i++) {
    combat.step();
    for (const shot of combat.projectiles) {
      const stage = shot.heroWave?.jadeStage;
      if (!stage || shot.sourceHeroId !== caster.id || shot.launchedAt !== combat.elapsed) continue;
      const cast = shot.heroCast!;
      const pose = heroWavePose(shot)!;
      const hand = heroVisualCastSocket(cast);
      near(pose.x, hand.x); near(pose.y, hand.y);
      near(shot.dirX, pose.dirX); near(shot.dirY, pose.dirY);
      assert.ok(shot.dirX * cast.dirX + shot.dirY * cast.dirY > 0, 'ordinary collision follows the visible swing');
      const cue = combat.heroSkillCues.find(c => c.at === combat.elapsed && c.kind === 'muzzle' && c.jadeStage === stage);
      assert.ok(cue);
      near(cue.x, hand.x); near(cue.y, hand.y); near(cue.dirX, shot.dirX); near(cue.dirY, shot.dirY);
      shots.push({ stage, at: shot.launchedAt, targetId: shot.targetId, limit: shot.heroWave!.limit });
      caster.readyAt = Infinity;
    }
    const contacts = combat.impacts.filter(h => h.at === combat.elapsed && (h.skillMark === 'jade-big' || h.skillMark === 'jade-small'));
    if (contacts.length) { hits.push(...contacts); energy.push(caster.heroUltimate!.cooldownReadyAt!); }
  }
  assert.deepEqual(shots.map(s => s.stage), ['big', 'small']);
  near(shots[1].at - shots[0].at, 4 * COMBAT_STEP);
  return { shots, hits, energy };
}

for (const [mode, make] of Object.entries(modes)) {
  test(`${mode}: a close northeast swing cannot hit or charge from a soldier behind Guan Yu`, () => {
    const combat = make();
    const { caster, spawn } = fixture(combat);
    const front = spawn({ x: 380, y: 880 });
    const behind = spawn({ x: 360, y: 934 });
    const { shots, hits, energy } = observeCast(combat, caster);
    assert.deepEqual(shots.map(s => s.targetId), [front.id, front.id]);
    assert.deepEqual(hits.map(h => [h.targetId, h.skillMark, h.damage]), [[front.id, 'jade-big', 12], [front.id, 'jade-small', 5]]);
    assert.equal(front.maxHp - front.hp, 17);
    assert.equal(behind.hp, behind.maxHp);
    assert.equal(energy.length, 2); assert.equal(energy[0], energy[1], 'hits do not alter the CD deadline');
    const cast = { x: caster.x, y: caster.y, hero: 'hero-guan-yu', dirX: Math.SQRT1_2, dirY: -Math.SQRT1_2,
      targetDistance: Math.hypot(front.x - caster.x, front.y - caster.y) } as const;
    const socket = heroCastSocket(cast);
    const reach = Math.hypot(front.x - socket.x, hitY(front) - socket.y);
    near(shots[0].limit, reach + HERO_SKILLS.jade.carry);
    near(shots[1].limit, reach + HERO_SKILLS.jade.carry * JADE_DOUBLE_SLASH.smallScale);
  });

  test(`${mode}: both blades still land independently in all eight bearings, close and at range`, () => {
    for (const distance of [29, 175]) for (let i = 0; i < 8; i++) {
      const combat = make();
      const { caster, spawn, point } = fixture(combat);
      const angle = i * Math.PI / 4;
      const front = spawn({ x: point.x + distance * Math.cos(angle), y: point.y + distance * Math.sin(angle) });
      const { hits, energy } = observeCast(combat, caster);
      assert.deepEqual(hits.map(h => [h.targetId, h.skillMark]), [[front.id, 'jade-big'], [front.id, 'jade-small']], `${distance} at bearing ${i}`);
      assert.equal(front.maxHp - front.hp, caster.stats.damage);
      assert.equal(energy.length, 2); assert.equal(energy[0], energy[1], 'hits do not alter the CD deadline');
    }
  });

  test(`${mode}: each blade pierces two distinct enemies at most, bypassing an ally`, () => {
    const combat = make();
    const { caster, spawn, point } = fixture(combat);
    const friend = spawn({ x: point.x, y: point.y - 78 }, 'ally');
    const [locked, second, third] = [105, 137, 171].map(d => spawn({ x: point.x, y: point.y - d }));
    const { hits, energy } = observeCast(combat, caster);
    for (const [stage, damage] of [['jade-big', [12, 6]], ['jade-small', [5, 2]]] as const) {
      assert.deepEqual(hits.filter(h => h.skillMark === stage).map(h => [h.targetId, h.damage]), [[locked.id, damage[0]], [second.id, damage[1]]]);
    }
    assert.deepEqual([locked, second, third, friend].map(u => u.maxHp - u.hp), [17, 8, 0, 0]);
    assert.equal(energy.length, 4); assert.ok(energy.every(value => value === energy[0]), 'multi-target hits do not alter CD');
  });

  test(`${mode}: a lethal first blade does not spend the second hit on a corpse`, () => {
    const combat = make();
    const { caster, spawn, point } = fixture(combat);
    const locked = spawn({ x: point.x, y: point.y - 105 }, 'enemy', 12);
    const second = spawn({ x: point.x, y: point.y - 137 });
    const { hits, energy } = observeCast(combat, caster);
    assert.deepEqual(hits.filter(h => h.targetId === locked.id).map(h => [h.skillMark, h.damage]), [['jade-big', 12]]);
    assert.deepEqual(hits.filter(h => h.targetId === second.id).map(h => [h.skillMark, h.damage]), [['jade-big', 6], ['jade-small', 2]]);
    assert.equal(locked.hp, 0);
    assert.equal(second.maxHp - second.hp, 8);
    assert.equal(energy.length, 3); assert.ok(energy.every(value => value === energy[0]), 'lethal hits do not alter CD');
  });
}
