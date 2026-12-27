import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { ARENA, COMBAT_STEP } from '../src/battle/combat/config.ts';
import { canAutoTarget } from '../src/battle/combat/auto-target.ts';
import { applyDamage, hitY } from '../src/battle/combat/damage.ts';
import type { Impact, Soldier, SoldierSpawn } from '../src/battle/combat/model.ts';
import { BattleRoster } from '../src/battle/combat/roster.ts';
import { SCIENTIST_BLINK, ScientistBlink, scientistLanding } from '../src/battle/combat/scientist-blink.ts';
import { drawScientistBlink, drawScientistHit, scientistBlinkPose, scientistBossBodyAlpha, SCIENTIST_VFX_CELL } from '../src/battle/scientist-blink-fx.ts';
import { RUNTIME_RESOURCES } from '../src/resources.ts';
import { PORTAL_ART } from '../src/story/assets.ts';
import { LAB_EPISODE, StoryState } from '../src/story/episode.ts';
import { BATTLE_FORMATION } from './fixtures/battle.ts';

const sample = (): SoldierSpawn => ({ id: 'main-hero', hero: 'hero-guan-yu', team: 'ally', troop: 'guard', x: 359, y: 1110 });
const location = (p: { x: number; y: number }) => [p.x, p.y];
const rules = SCIENTIST_BLINK;

function scenario() {
  const roster = new BattleRoster({ ...BATTLE_FORMATION, generalInterval: undefined, playerProgression: false, soldiers: [sample(),
    { ...sample(), id: 'other-hero', x: 193, y: 1194 }, { id: 'only-a-troop', team: 'ally', troop: 'guard', x: 370, y: 950 }] });
  const boss = roster.spawnRecruit({ team: 'enemy', storyBossForm: 1, anchored: true, troop: 'archer', x: 360, y: 800 }, 0,
    undefined, { radius: 31, damage: 32 });
  const hero = roster.entities.get('main-hero') as Soldier;
  const other = roster.entities.get('other-hero') as Soldier;
  // An explicit locked facing avoids inferring back-side from an art pixel.
  hero.targetId = boss.id;
  const clock = new ScientistBlink();
  clock.beginForm(0);
  const at = rules.first;
  const advanceTo = (age: number) => clock.prepare(boss, at + age, roster, ARENA);
  return { roster, boss, hero, other, clock, advanceTo, at };
}

test('teleport locks a real hero, hits once at contact with normal defense, and returns to the same center', () => {
  const { roster, boss, hero, other, clock, advanceTo, at } = scenario();
  const impacts: Impact[] = [], hp = hero.hp, otherHp = other.hp, cartHp = roster.carts.ally.hp;
  advanceTo(-.02); assert.equal(boss.scientistCast, undefined);
  advanceTo(0); const cast = boss.scientistCast!;
  assert.equal(cast.targetId, hero.id);
  assert.ok(cast.landing.y > hero.y, 'behind a north-facing hero is below that hero');
  advanceTo(rules.leave - .02); assert.deepEqual(location(boss), [360, 800]);
  advanceTo(rules.leave); assert.deepEqual(location(boss), location(cast.landing));
  assert.ok(scientistBlinkPose(cast, at + .35).alpha < .3);
  advanceTo(rules.hit - .02); assert.equal(clock.strike(boss, at + rules.hit - .02, roster), undefined);
  assert.equal(hero.hp, hp);
  advanceTo(rules.hit);
  const strike = clock.strike(boss, at + rules.hit, roster)!;
  assert.equal(strike.target, hero);
  assert.equal(strike.amount, boss.stats.damage);
  hero.shieldUntil = at + rules.hit + 1;
  applyDamage([strike], impacts, [], [], at + rules.hit, () => .5);
  assert.ok(hero.hp < hp && hp - hero.hp < strike.amount);
  assert.deepEqual(impacts.map(hit => hit.targetId), [hero.id]);
  assert.equal(clock.strike(boss, at + rules.hit + .04, roster), undefined);
  advanceTo(rules.home); assert.deepEqual(location(boss), [360, 800]);
  advanceTo(rules.end); assert.equal(boss.scientistCast, undefined);
  advanceTo(rules.end + rules.cooldown - .02); assert.equal(boss.scientistCast, undefined);
  assert.equal(other.hp, otherHp); assert.equal(roster.carts.ally.hp, cartHp);
});

test('both boss forms deny locks on departure through exactly .30 seconds after the ending tick', () => {
  for (const form of [1, 2] as const) {
    const { roster, boss, hero, advanceTo, at } = scenario();
    boss.storyBossForm = form;
    const troop = roster.entities.get('only-a-troop') as Soldier;
    Object.assign(troop, { targetId: boss.id, swingAt: at + 1 });
    advanceTo(0);
    advanceTo(rules.leave - .001);
    assert.equal(canAutoTarget(boss), true);
    assert.equal(hero.targetId, boss.id);
    assert.equal(troop.targetId, boss.id);
    assert.equal(scientistBossBodyAlpha(boss, 1), 1);
    advanceTo(rules.leave);
    assert.equal(canAutoTarget(boss), false);
    assert.equal(hero.targetId, undefined);
    assert.equal(troop.targetId, undefined);
    assert.equal(troop.swingAt, undefined);
    assert.equal(scientistBossBodyAlpha(boss, .15), .15, 'portal fade still takes precedence');
    advanceTo(rules.home);
    assert.deepEqual(location(boss), [360, 800]);
    assert.equal(canAutoTarget(boss), false);
    const endingTick = rules.end + COMBAT_STEP / 2;
    advanceTo(endingTick);
    assert.equal(boss.scientistCast, undefined);
    advanceTo(endingTick + .299);
    assert.equal(canAutoTarget(boss), false);
    assert.ok(scientistBossBodyAlpha(boss, 1) < .5);
    advanceTo(endingTick + .30);
    assert.equal(canAutoTarget(boss), true);
    assert.equal(scientistBossBodyAlpha(boss, 1), 1);
  }
});

test('the recruited scientist is not granted the boss lock immunity', () => {
  const { roster } = scenario();
  roster.spawnRecruit({ team: 'enemy', troop: 'guard', x: 390, y: 870 }, 0);
  assert.ok(roster.recruitGeneral({ id: 'rescued-doctor', x: 390, y: 1070, team: 'ally' }, 'hero-scientist', 'archer', 0));
  const recruit = roster.entities.get('rescued-doctor') as Soldier;
  const clock = new ScientistBlink();
  clock.beginForm(0);
  clock.prepare(recruit, rules.first, roster, ARENA);
  assert.ok(recruit.scientistCast);
  clock.prepare(recruit, rules.first + rules.leave, roster, ARENA);
  assert.ok(recruit.scientistCast.movedOut);
  assert.equal(canAutoTarget(recruit), true);
  assert.equal(scientistBossBodyAlpha(recruit, 1), 1);
});

test('a dead or revived lock never retargets; a troop-only side does not activate the skill', () => {
  const { roster, boss, hero, other, clock, advanceTo, at } = scenario();
  hero.hp = other.hp = 0;
  advanceTo(0); assert.equal(boss.scientistCast, undefined);
  hero.hp = hero.maxHp;
  advanceTo(0); assert.equal(boss.scientistCast!.targetId, hero.id);
  advanceTo(rules.leave);
  hero.hp = 0; other.hp = other.maxHp;
  hero.hp = hero.maxHp; hero.enteredAt = at + 1;
  advanceTo(rules.hit); assert.equal(clock.strike(boss, at + rules.hit, roster), undefined);
  assert.equal(boss.scientistCast!.releaseAt, undefined);
  advanceTo(rules.home); assert.deepEqual(location(boss), [360, 800]);
});

test('outer slots find a legal rear flank rather than clipping through the arena or the cart', () => {
  const { roster, boss, hero } = scenario();
  Object.assign(hero, { x: 75.5, y: 1194, aimX: 0, aimY: -1 });
  const p = scientistLanding(boss, hero, roster, ARENA)!;
  assert.ok(p.x > ARENA.left && p.y > hero.y && p.y < ARENA.bottom);
  assert.ok(Math.hypot(p.x - hero.x, p.y - hero.y) > hero.radius + boss.radius);
});

test('story clock holds the teleport and keeps the normal boss attack suspended until return', () => {
  const state = new StoryState(LAB_EPISODE, [], () => {}, () => .3);
  state.action('start');
  state.action('refresh-heroes'); state.action('hero-card-1');
  const c = state.combat;
  // Keep the real story phase transitions but finish its waves quickly for this cast fixture.
  for (let step = 0; step < 60 * 70 && !c.boss?.scientistCast; step++) {
    if (c.boss) { c.boss.hp = c.boss.maxHp; c.boss.readyAt = Infinity; }
    for (const unit of c.soldiers) if (unit.team === 'enemy' && !unit.storyBossForm) { unit.hp = 0; unit.fallAt = c.elapsed; }
    state.advance(COMBAT_STEP);
  }
  const boss = c.boss!, cast = boss.scientistCast!;
  assert.ok(cast);
  for (const unit of c.soldiers) if (unit.team === 'ally') unit.readyAt = Infinity;
  boss.readyAt = 0;
  for (let i = 0; i < 22; i++) state.advance(COMBAT_STEP);
  assert.deepEqual(location(boss), location(cast.landing));
  assert.equal(boss.swingAt, undefined);
  assert.equal(state.action('pause'), true);
  const freeze = c.elapsed;
  state.advance(.25); assert.equal(c.elapsed, freeze);
  assert.equal(state.action('resume'), true);
  const observed = new Set<Impact>();
  while (c.elapsed <= cast.at + rules.end + COMBAT_STEP) {
    boss.hp = boss.maxHp;
    state.advance(COMBAT_STEP);
    for (const hit of c.impacts) if (hit.kind === 'scientist-strike') observed.add(hit);
  }
  assert.equal(observed.size, 1);
  assert.equal([...observed][0].targetId, cast.targetId);
  assert.deepEqual(location(boss), location(cast.origin));
  assert.equal(canAutoTarget(boss), false, 'return and cast completion do not restore the lock yet');

  const recruit = c.soldiers.find(unit => unit.team === 'ally' && !!unit.hero && unit.hp)!;
  const guard = c.soldiers.find(unit => unit.team === 'ally' && !unit.hero && unit.hp)!;
  assert.ok(recruit && guard);
  const standNearBoss = () => {
    for (const [index, unit] of [recruit, guard].entries()) {
      Object.assign(unit, { x: boss.x + (index === 0 ? -49 : 49), y: boss.y + 28, entry: undefined, knockback: undefined });
    }
  };
  standNearBoss();
  const pausedAt = c.elapsed, unlockAt = boss.scientistUntargetableUntil!;
  assert.equal(state.action('pause'), true);
  state.advance(.4);
  assert.equal(c.elapsed, pausedAt);
  assert.equal(canAutoTarget(boss), false);
  assert.equal(state.action('resume'), true);

  // An arrow fired before departure can still impact the translucent doctor and may award coins.
  c.projectiles.push({ x: boss.x, y: hitY(boss), dirX: 0, dirY: -1, kind: 'arrow', team: 'ally',
    targetId: boss.id, damage: 7, speed: 600, launchedAt: cast.at });
  const hpBeforeArrow = boss.hp;
  state.advance(COMBAT_STEP);
  assert.ok(boss.hp < hpBeforeArrow);
  assert.equal(c.impacts.filter(hit => hit.targetId === boss.id && hit.kind === 'arrow' && hit.at === c.elapsed).length, 1);
  const coins = c.bossHitCoins.filter(drop => drop.at === c.elapsed).map(drop => drop.coins);
  assert.ok(coins.length === 1 || coins.length === 2);
  assert.ok(coins[0] === 1 || coins[0] === 2);
  if (coins.length === 2) assert.ok(coins[1] >= 10 && coins[1] <= 15);

  while (c.elapsed + 1e-8 < unlockAt) {
    assert.notEqual(recruit.targetId, boss.id);
    assert.notEqual(guard.targetId, boss.id);
    standNearBoss();
    state.advance(COMBAT_STEP);
  }
  assert.ok(Math.abs(c.elapsed - unlockAt) < 1e-8, 'unlocks within the same step as the deadline');
  assert.equal(canAutoTarget(boss), true);
  assert.equal(recruit.targetId, boss.id);
  assert.equal(guard.targetId, boss.id);
});

test('native story atlas renders a departure flash and uses a different cell for a real impact', async () => {
  const raw = await readFile(PORTAL_ART.blackHole);
  assert.equal(raw[25], 6);
  assert.deepEqual([raw.readUInt32BE(16), raw.readUInt32BE(20)], [4 * SCIENTIST_VFX_CELL, 4 * SCIENTIST_VFX_CELL]);
  assert.ok(RUNTIME_RESOURCES.some(r => r.path === PORTAL_ART.blackHole && r.group === 'story'));
  const { boss, advanceTo, at } = scenario();
  advanceTo(0);
  const image = {} as CanvasImageSource;
  const draws: number[] = [];
  const ctx = new Proxy({ drawImage(_img: CanvasImageSource, x: number, y: number) {
    draws.push(x / SCIENTIST_VFX_CELL + 4 * y / SCIENTIST_VFX_CELL);
  } }, { get: (o, k) => Reflect.get(o, k) ?? (() => {}) }) as unknown as CanvasRenderingContext2D;
  drawScientistBlink(ctx, image, boss.scientistCast!, at + .47);
  assert.ok(draws.includes(5));
  assert.ok(!draws.includes(13));
  draws.length = 0;
  drawScientistHit(ctx, image, { x: 360, y: 1000, kind: 'scientist-strike', target: 'soldier', targetId: 'main-hero', team: 'enemy', at, damage: 32 }, at);
  assert.deepEqual(draws, [13]);
});
