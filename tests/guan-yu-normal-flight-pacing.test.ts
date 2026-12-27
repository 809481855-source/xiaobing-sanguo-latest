import assert from 'node:assert/strict';
import test from 'node:test';
import { COMBAT_STEP } from '../src/battle/combat/config.ts';
import type { Projectile, SoldierSpawn } from '../src/battle/combat/model.ts';
import { FramePacer } from '../src/battle/frame-pacer.ts';
import { interpolateGuanYuFlight } from '../src/battle/guan-yu-normal-fx.ts';
import { BattleState } from '../src/battle/state.ts';
import { ChallengeState } from '../src/challenge/state.ts';
import { LAB_EPISODE, StoryState } from '../src/story/episode.ts';
import { BATTLE_FORMATION } from './fixtures/battle.ts';

const step = COMBAT_STEP;
const near = (actual: number, expected: number) => assert.ok(Math.abs(actual - expected) < 1e-7, `${actual} != ${expected}`);

function paints(hz: number, cost: number, idle = false) {
  const pacer = new FramePacer();
  const times: number[] = [];
  for (let i = 0; i < hz * 8; i++) {
    const time = i * 1000 / hz;
    if (!pacer.due(time, idle)) continue;
    times.push(time);
    pacer.painted(time, cost, idle);
  }
  return times;
}

for (const hz of [30, 60, 90, 120, 144]) test(`paint pacing at ${hz} Hz fills slots without exceeding its sustained budget`, () => {
  for (const [cost, idle, rate] of [[3, false, Math.min(60, hz)], [16, false, 30], [3, true, 30]] as const) {
    const times = paints(hz, cost, idle).filter(t => t >= 1000);
    assert.ok(Math.abs(times.length - 7 * rate) <= 1, `bad pacing: ${times.length} paints at ${hz} Hz with ${cost} ms cost`);
    const gaps = times.slice(1).map((t, i) => t - times[i]);
    const displayPeriod = 1000 / hz;
    assert.ok(Math.min(...gaps) >= Math.floor(hz / rate) * displayPeriod - 1e-7);
    assert.ok(Math.max(...gaps) <= Math.ceil(hz / rate) * displayPeriod + 1e-7);
  }
});

test('a long RAF stall cannot replay missed paints, and forced input reanchors the next slot', () => {
  const pacer = new FramePacer();
  pacer.painted(0, 3, false);
  assert.equal(pacer.due(301, false), true);
  pacer.painted(301, 3, false);
  assert.equal(pacer.due(303, false), false);
  pacer.painted(307, 3, false, true);
  assert.equal(pacer.due(316, false), false);
  assert.equal(pacer.due(324, false), true);
});

const hero = { id: 'guan', hero: 'hero-guan-yu', team: 'ally', troop: 'lancer', x: 360, y: 960 } as const;
const foe = { id: 'durable', troop: 'guard', team: 'enemy', x: 405, y: 755, maxHp: 100000 } as const;
const makeVersus = () => new BattleState({ ...BATTLE_FORMATION, soldiers: [] }, () => () => .99);
const makeChallenge = () => new ChallengeState(() => .99, true, [], undefined, ['hero-guan-yu']);
const makeStory = () => new StoryState(LAB_EPISODE, [], () => {}, () => .99, () => .99, ['hero-guan-yu']);
function watchDuel(make: typeof makeVersus | typeof makeChallenge, hz: number) {
  const state = make();
  state.action('start');
  const spawn = (a: SoldierSpawn) => state.combat['roster'].spawnRecruit(a, 0);
  const target = spawn(foe);
  const caster = spawn(hero);
  for (const u of [target, caster]) u.stats = { ...u.stats, moveSpeed: 0 };
  target.readyAt = Infinity;
  const releases = new Map<string, number>();
  const hits = new Map<number, { damage: number; energy: number; small: boolean }>();
  let paused = false, sampled = false;
  for (let i = 0; i < hz * 5 && hits.size < 2; i++) {
    state.advance(1 / hz);
    const { combat, elapsed, combatFrameRemainder: remain } = state;
    near(elapsed / step, Math.round(elapsed / step));
    for (const cue of combat.heroSkillCues) {
      if (cue.kind === 'muzzle' && cue.jadeStage && !releases.has(cue.jadeStage)) {
        releases.set(cue.jadeStage, cue.at);
        if (cue.jadeStage === 'big') caster.readyAt = Infinity;
      }
    }
    for (const shot of combat.projectiles) if (shot.heroWave?.jadeStage) {
      const view = interpolateGuanYuFlight(shot, remain);
      assert.ok(view.traveled! <= shot.traveled! && view.traveled! >= Math.max(0, shot.traveled! - step * shot.speed) - 1e-8);
      if (view.traveled! > 0 && remain! > step * .01 && remain! < step * .99) {
        sampled = true;
        if (!paused) {
          paused = true;
          state.action('pause'); state.advance(.25);
          assert.equal(state.phase, 'paused');
          assert.equal(state.elapsed, elapsed);
          assert.equal(state.combatFrameRemainder, remain);
          assert.deepEqual(interpolateGuanYuFlight(shot, state.combatFrameRemainder), view);
          state.action('resume');
        }
      }
    }
    for (const hit of combat.impacts) if (hit.targetId === target.id && hit.style === 'jade' && !hits.has(hit.at))
      hits.set(hit.at, { damage: hit.damage, energy: caster.heroUltimate!.cooldownReadyAt!, small: hit.skillMark === 'jade-small' });
  }
  if (hz === 144) assert.ok(paused && sampled, 'exercise a fractional draw during pause and resume');
  assert.deepEqual([...releases.keys()], ['big', 'small']);
  near(releases.get('small')! - releases.get('big')!, step * 4);
  const [big, small] = [...hits.values()];
  assert.equal(hits.size, 2);
  assert.ok(big.damage > small.damage && small.damage > 0);
  assert.equal(big.damage + small.damage, caster.stats.damage);
  assert.deepEqual([big.small, small.small], [false, true]);
  assert.equal(big.energy, small.energy, 'neither hit shortens the CD deadline');
  return { releases: [...releases], hits: [...hits] };
}

for (const [mode, make] of [['versus', makeVersus], ['challenge', makeChallenge], ['story', makeStory]] as const)
  test(`${mode}: fractional paints and pause don't change either real hit, its cooldown or cast timing`, () => {
    assert.deepEqual(watchDuel(make, 144), watchDuel(make, 60));
  });

for (const jadeStage of ['big', 'small'] as const) test(`${jadeStage} fills in straight-flight positions only within confirmed ticks`, () => {
  const speed = 1000;
  const origin = { x: 300, y: 80 };
  let ticks = 7;
  const shot: Projectile = {
    ...origin, kind: 'wave', team: 'ally', style: 'jade', dirX: .6, dirY: .8, targetId: 'foe', damage: 20, speed,
    heroWave: { origin, style: 'jade', variant: 'main', hits: new Set(), canHitCart: false, jadeStage, limit: 480 },
  };
  for (const time of paints(144, 3).slice(0, 18)) {
    ticks = 7 + Math.floor((time * .001 + 1e-10) / step);
    const traveled = ticks * step * speed;
    const confirmed = Object.freeze({ ...shot, traveled, x: origin.x + traveled * shot.dirX, y: origin.y + traveled * shot.dirY });
    const result = interpolateGuanYuFlight(confirmed, 7 * step + time * .001 - ticks * step);
    const continuous = (6 * step + time * .001) * speed;
    near(result.traveled!, continuous);
    near(result.x, origin.x + continuous * shot.dirX); near(result.y, origin.y + continuous * shot.dirY);
    assert.equal(result.heroWave, confirmed.heroWave);
    assert.equal(result.dirX, confirmed.dirX); assert.equal(result.dirY, confirmed.dirY);
    assert.equal(interpolateGuanYuFlight(confirmed, undefined), confirmed);
  }
  assert.equal(interpolateGuanYuFlight(shot, 0), shot, 'a newly emitted blade never moves behind its start');
  const other = { ...shot, traveled: 150, heroWave: undefined };
  assert.equal(interpolateGuanYuFlight(other, 0), other);
});
