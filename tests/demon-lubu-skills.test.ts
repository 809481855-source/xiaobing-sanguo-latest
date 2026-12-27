import test from 'node:test';
import assert from 'node:assert/strict';
import { DemonLubuSkills, DEMON_LUBU_SKILLS } from '../src/story/demon-lubu-skills.ts';
import { GENERAL_SLOTS } from '../src/battle/catalog.ts';
import { DEMON_LUBU_EPISODE } from '../src/story/episode.ts';
import type { CombatBoard, Damage, Soldier } from '../src/battle/combat/model.ts';

const soldier = (id: string, team: 'ally' | 'enemy', x: number, y: number, airborne = false) =>
  ({ id, team, x, y, hp: 1000, maxHp: 1000, radius: 14, kind: 'soldier', troop: 'guard', airborne } as Soldier);
const setup = () => {
  const boss = soldier('boss', 'enemy', 360, 600);
  const a = soldier('front', 'ally', 360, 700);
  const far = soldier('far', 'ally', 360, 1100);
  const rear = soldier('behind', 'ally', 360, 500);
  const air = soldier('air', 'ally', 400, 710, true);
  const ally = [a, far, rear, air];
  const board = { teams: { ally, enemy: [boss] }, soldiers: [boss, ...ally], carts: {}, entities: new Map() } as unknown as CombatBoard;
  return { boss, a, far, rear, air, board };
};

test('slam strikes the forward ground cone once and does not hit behind, out of range or air', () => {
  const { boss, a, far, rear, air, board } = setup(), skill = new DemonLubuSkills(), hits: Damage[] = [];
  skill.begin(0); skill.advance(boss, board, 1, hits); skill.advance(boss, board, 1.9, hits); skill.advance(boss, board, 2, hits);
  assert.deepEqual(hits.map(hit => hit.target.id), [a.id]);
  assert.ok(!hits.some(hit => [far.id, rear.id, air.id].includes(hit.target.id)));
});

test('roar hits all living allied units including air, once, and pauses with unchanged time', () => {
  const { boss, board } = setup(), skill = new DemonLubuSkills(), hits: Damage[] = [];
  skill.begin(0); skill.advance(boss, board, 1, hits); skill.advance(boss, board, 2.4, hits);
  hits.length = 0; skill.advance(boss, board, 5, hits); skill.advance(boss, board, 5.75, hits); skill.advance(boss, board, 5.75, hits);
  assert.equal(hits.length, 4); assert.ok(hits.every(hit => hit.canHitAir));
});

test('summon releases exactly three independent swept collision horses and clears on death', () => {
  const { boss, board, a } = setup(), skill = new DemonLubuSkills(), hits: Damage[] = [];
  skill.begin(0); skill.advance(boss, board, 1, hits); skill.advance(boss, board, 2.4, hits);
  skill.advance(boss, board, 5, hits); skill.advance(boss, board, 6.4, hits);
  hits.length = 0; skill.advance(boss, board, 9, hits); skill.advance(boss, board, 9.7, hits);
  assert.equal(skill.horses.length, 3);
  skill.advance(boss, board, 10.1, hits);
  assert.equal(hits.filter(hit => hit.target.id === a.id).length, 1);
  skill.advance(boss, board, 10.1, hits);
  assert.equal(hits.filter(hit => hit.target.id === a.id).length, 1);
  boss.hp = 0; skill.advance(boss, board, 10.2, hits);
  assert.equal(skill.horses.length, 0); assert.equal(skill.cast, undefined);
});


test('from the new entrance all hero slots can be reached by the actual leap and horse collisions', () => {
  const entrance = DEMON_LUBU_EPISODE.bossEntrance;
  assert.equal(entrance.centerY, 550);
  for (const slot of GENERAL_SLOTS.filter(slot => slot.team === 'ally')) {
    const boss = soldier('boss', 'enemy', entrance.x, entrance.centerY);
    const hero = Object.assign(soldier('hero', 'ally', slot.x, slot.y), { hero: 'hero-lu-bu' as const });
    const board = { teams: { ally: [hero], enemy: [boss] }, soldiers: [boss, hero], carts: {}, entities: new Map() } as unknown as CombatBoard;
    const skill = new DemonLubuSkills(), hits: Damage[] = [];
    skill.begin(0); skill.advance(boss, board, 1, hits);
    const landing = skill.cast!.landing!;
    assert.ok(Math.hypot(hero.x - landing.x, hero.y - landing.y) <= DEMON_LUBU_SKILLS.slam.range + hero.radius, slot.id);
    skill.advance(boss, board, 1.9, hits);
    assert.equal(hits.filter(hit => hit.target === hero).length, 1, slot.id + ' slam');
    skill.advance(boss, board, 2.4, hits);
    skill.advance(boss, board, 5, hits); skill.advance(boss, board, 5.75, hits);
    assert.equal(hits.filter(hit => hit.target === hero).length, 2, slot.id + ' roar');
    skill.advance(boss, board, 6.4, hits);
    // Verify full horse travel from the new entrance, not the closer leap landing.
    boss.x = entrance.x; boss.y = entrance.centerY;
    skill.advance(boss, board, 9, hits); skill.advance(boss, board, 9.7, hits);
    skill.advance(boss, board, 12, hits);
    assert.equal(hits.filter(hit => hit.target === hero).length, 3, slot.id + ' horses');
  }
});

test('slam aims at an eligible grounded hero instead of an unreachable airborne unit', () => {
  const boss = soldier('boss', 'enemy', 360, 550), air = soldier('air', 'ally', 360, 600, true);
  const hero = Object.assign(soldier('hero', 'ally', 360, 1110), { hero: 'hero-lu-bu' as const });
  const board = { teams: { ally: [air, hero], enemy: [boss] }, carts: {} } as unknown as CombatBoard;
  const skill = new DemonLubuSkills(), hits: Damage[] = [];
  skill.begin(0); skill.advance(boss, board, 1, hits); skill.advance(boss, board, 1.9, hits);
  assert.deepEqual(hits.map(hit => hit.target.id), ['hero']);
});


test('near-hero damage queues retreat until the current cast ends; released horses keep travelling', () => {
  const { boss, a, board } = setup(), skill = new DemonLubuSkills(), hits: Damage[] = [];
  a.y = 950; a.hero = 'hero-lu-bu'; board.teams.ally = [a];
  const home = { x: boss.x, y: boss.y };
  skill.begin(0, home);
  boss.hp -= 60; skill.afterDamage(boss, board, .5);
  assert.deepEqual({x: boss.x, y: boss.y}, home, 'damage before landing does not count');
  skill.advance(boss, board, 1, hits); skill.advance(boss, board, 1.9, hits);
  const landed = { x: boss.x, y: boss.y };
  boss.hp -= 49; skill.afterDamage(boss, board, 2);
  assert.deepEqual({x: boss.x, y: boss.y}, landed);
  skill.horses.push({ origin: {x: 360, y: 600}, dir: {x: 0, y: 1}, at: 2, previous: 0, hits: new Set() });
  boss.hp -= 1; skill.afterDamage(boss, board, 2.1);
  assert.deepEqual({x: boss.x, y: boss.y}, landed, 'wait for slam recovery');
  skill.advance(boss, board, 2.4, hits); skill.afterDamage(boss, board, 2.4);
  assert.deepEqual({x: boss.x, y: boss.y}, home);
  assert.deepEqual(skill.teleport, { from: landed, to: home, at: 2.4 });
  assert.equal(skill.horses.length, 1);
  skill.advance(boss, board, 3.04, hits); assert.equal(skill.cast, undefined);
  skill.advance(boss, board, 3.05, hits); assert.equal(skill.cast?.kind, 'roar');
  skill.advance(boss, board, 4.45, hits); skill.advance(boss, board, 7.05, hits); skill.advance(boss, board, 9.45, hits);
  skill.advance(boss, board, 11.05, hits); skill.advance(boss, board, 11.95, hits);
  assert.notDeepEqual({x: boss.x, y: boss.y}, home);
  boss.hp -= 50; skill.afterDamage(boss, board, 12);
  skill.advance(boss, board, 12.45, hits); skill.afterDamage(boss, board, 12.45);
  assert.deepEqual({x: boss.x, y: boss.y}, home, 'new landing starts a fresh damage budget');
});

test('lethal damage never teleports the defeated boss away from the defeat location', () => {
  const { boss, board } = setup(), skill = new DemonLubuSkills(), hits: Damage[] = [];
  skill.begin(0); skill.advance(boss, board, 1, hits); skill.advance(boss, board, 1.9, hits);
  const landed = { x: boss.x, y: boss.y };
  boss.hp = 0; skill.afterDamage(boss, board, 2);
  assert.deepEqual({x: boss.x, y: boss.y}, landed); assert.equal(skill.teleport, undefined);
});


test('jump slash advances toward its target by at most one fixed maximum distance', () => {
  const { boss, a, board } = setup(), skill = new DemonLubuSkills(), hits: Damage[] = [];
  boss.y = 500; a.y = 1200; board.teams.ally = [a];
  const home = { x: boss.x, y: boss.y };
  skill.begin(0); skill.advance(boss, board, 1, hits);
  const landing = skill.cast!.landing!;
  assert.equal(Math.hypot(landing.x - home.x, landing.y - home.y), DEMON_LUBU_SKILLS.slam.maxLeap);
  assert.ok(landing.y < a.y, 'does not pass the target');
  skill.advance(boss, board, 1.9, hits);
  assert.deepEqual({ x: boss.x, y: boss.y }, landing);
});

test('large distant damage or nearby soldiers never trigger retreat; only nearby hero damage accumulates', () => {
  const { boss, a, far, board } = setup(), skill = new DemonLubuSkills(), hits: Damage[] = [];
  const home = { x: boss.x, y: boss.y };
  a.y = 950; a.hero = 'hero-lu-bu'; board.teams.ally = [a, far]; far.y = 970;
  skill.begin(0); skill.advance(boss, board, 1, hits); skill.advance(boss, board, 1.9, hits);
  const landed = { x: boss.x, y: boss.y };
  a.y = 1200; far.y = boss.y + 30; // A soldier is close, but the only hero is not.
  boss.hp -= 100; skill.afterDamage(boss, board, 2);
  assert.deepEqual({ x: boss.x, y: boss.y }, landed);
  a.y = boss.y + 80;
  skill.afterDamage(boss, board, 2.1);
  assert.deepEqual({ x: boss.x, y: boss.y }, landed, 'old distant damage cannot trigger a later retreat');
  boss.hp -= 20; skill.afterDamage(boss, board, 2.2);
  a.y = 1200; boss.hp -= 5; skill.afterDamage(boss, board, 2.3);
  a.y = boss.y + 80; boss.hp -= 30; skill.advance(boss, board, 2.4, hits); skill.afterDamage(boss, board, 2.4);
  assert.deepEqual({ x: boss.x, y: boss.y }, landed, 'leaving proximity resets the damage window');
  boss.hp -= 20; skill.afterDamage(boss, board, 2.5);
  assert.deepEqual({ x: boss.x, y: boss.y }, home, '50 damage near the hero reaches 5% of max HP');
});

test('a nearby defeated or undeployed hero does not enable the retreat', () => {
  const { boss, a, board } = setup(), skill = new DemonLubuSkills(), hits: Damage[] = [];
  a.y = 950; a.hero = 'hero-lu-bu'; board.teams.ally = [a];
  skill.begin(0); skill.advance(boss, board, 1, hits); skill.advance(boss, board, 1.9, hits);
  const landed = { x: boss.x, y: boss.y };
  a.hp = 0; boss.hp -= 80; skill.afterDamage(boss, board, 2);
  assert.deepEqual({ x: boss.x, y: boss.y }, landed);
  a.hp = 100; a.entry = { startY: -20, mergeY: 100, destination: {x:a.x,y:a.y}, merged: false };
  boss.hp -= 80; skill.afterDamage(boss, board, 2.1);
  assert.deepEqual({ x: boss.x, y: boss.y }, landed);
});


test('lethal-range pressure during a second leap queues retreat until landing and impact, then attacks resume quickly', () => {
  const { boss, a, board } = setup(), skill = new DemonLubuSkills(), hits: Damage[] = [];
  a.y = 950; a.hero = 'hero-lu-bu'; board.teams.ally = [a];
  const home = {x: boss.x, y: boss.y}; skill.begin(0);
  for (const time of [1, 1.9, 2.4, 5, 6.4, 9, 11.4]) { skill.advance(boss, board, time, hits); skill.afterDamage(boss, board, time); }
  a.y = 1200; skill.advance(boss, board, 13, hits); skill.advance(boss, board, 13.8, hits);
  assert.equal(skill.cast?.kind, 'slam'); assert.equal(skill.cast?.applied, false);
  boss.hp -= 50; skill.afterDamage(boss, board, 13.8);
  assert.equal(skill.teleport, undefined); assert.equal(skill.cast?.applied, false);
  const previous = hits.filter(hit => hit.target === a).length;
  skill.advance(boss, board, 13.9, hits); skill.afterDamage(boss, board, 13.9);
  assert.equal(hits.filter(hit => hit.target === a).length, previous + 1, 'landed slash damages exactly once');
  assert.equal(skill.teleport, undefined);
  skill.advance(boss, board, 14.4, hits); skill.afterDamage(boss, board, 14.4);
  assert.deepEqual({x: boss.x,y: boss.y}, home);
  skill.advance(boss, board, 15.04, hits); assert.equal(skill.cast, undefined);
  skill.advance(boss, board, 15.05, hits); assert.equal(skill.cast?.kind, 'roar');
});

test('queued retreat lets a roar release before teleport and does not skip the next skill', () => {
  const { boss, a, board } = setup(), skill = new DemonLubuSkills(), hits: Damage[] = [];
  a.y = 950; a.hero = 'hero-lu-bu'; board.teams.ally = [a]; skill.begin(0);
  skill.advance(boss, board, 1, hits); skill.advance(boss, board, 1.9, hits); skill.advance(boss, board, 2.4, hits);
  skill.advance(boss, board, 5, hits); assert.equal(skill.cast?.kind, 'roar');
  boss.hp -= 50; skill.afterDamage(boss, board, 5.1); assert.equal(skill.teleport, undefined);
  const before = hits.length; skill.advance(boss, board, 5.75, hits);
  assert.ok(hits.length > before); assert.equal(skill.teleport, undefined);
  skill.advance(boss, board, 6.4, hits); skill.afterDamage(boss, board, 6.4);
  assert.ok(skill.teleport); skill.advance(boss, board, 7.05, hits);
  assert.equal(skill.cast?.kind, 'horses');
});

test('slash hits inside the visible forward fan but not beyond its sides', () => {
  const boss = soldier('boss', 'enemy', 360, 600), focus = soldier('focus', 'ally', 360, 700);
  const inside = soldier('inside', 'ally', 450, 760), outside = soldier('outside', 'ally', 560, 745);
  const board = {teams: {ally: [focus, inside, outside], enemy: [boss]}, carts: {}} as unknown as CombatBoard;
  const skill = new DemonLubuSkills(), hits: Damage[] = [];
  skill.begin(0); skill.advance(boss, board, 1, hits);
  skill.advance(boss, board, 1.9, hits); skill.advance(boss, board, 2, hits);
  assert.deepEqual(hits.map(hit => hit.target.id), ['focus', 'inside']);
});
