import { DEMON_LUBU_ENTRANCE } from '../src/story/demon-lubu-entrance.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { COMBAT_STEP } from '../src/battle/combat/config.ts';
import { GENERAL_SLOTS } from '../src/battle/catalog.ts';
import { DEMON_LUBU_EPISODE, StoryCombat, StoryState } from '../src/story/episode.ts';

const rng = () => .125;
function removeMinions(combat: StoryCombat) {
  for (const unit of combat.soldiers) if (unit.team === 'enemy' && !unit.storyBossForm) {
    unit.hp = 0; unit.fallAt = combat.elapsed;
  }
}
function waitForBoss(combat: StoryCombat) {
  combat.carts.ally.maxHp = combat.carts.ally.hp = 50000;
  combat.carts.ally.cannon = undefined;
  if (combat.commanders?.ally) combat.commanders.ally.nextWaveAt = Infinity;
  for (let i = 0; i < 24000 && !combat.boss; i++) { removeMinions(combat); combat.step(); }
  assert.ok(combat.boss, 'third chapter must reach its boss');
}

test('third chapter reaches demon Lu Bu, cycles all three skills and clears skill state on defeat', () => {
  const combat = new StoryCombat([], rng, true, DEMON_LUBU_EPISODE, []);
  waitForBoss(combat);
  assert.equal(combat.boss!.maxHp, 8500);
  assert.equal(combat.boss!.x, DEMON_LUBU_EPISODE.bossEntrance.x);
  assert.equal(combat.boss!.y, 550);
  assert.equal(combat.demonLubuBossId, combat.boss!.id);
  const seen = new Set<string>();
  const initial = combat.carts.ally.hp;
  for (let i = 0; i < Math.ceil(13 / COMBAT_STEP); i++) {
    combat.step();
    if (combat.demonLubuSkills.cast) seen.add(combat.demonLubuSkills.cast.kind);
  }
  assert.deepEqual([...seen], ['slam', 'roar', 'horses']);
  assert.ok(combat.carts.ally.hp < initial, 'boss can still damage the cart with no troops left');
  combat.boss!.hp = 0; combat.step();
  assert.equal(combat.result, 'won'); assert.equal(combat.stage, 'rescue');
  assert.equal(combat.bossRescue?.actor, 'demon-lubu');
  assert.equal(combat.demonLubuSkills.cast, undefined); assert.equal(combat.demonLubuSkills.horses.length, 0);
});

test('third chapter healing is pauseable and recognises standard Lu Bu as already available', () => {
  let unlocks = 0;
  const state = new StoryState(DEMON_LUBU_EPISODE, [], () => { unlocks++; }, rng, () => 0);
  assert.equal(state.action('start'), true);
  const c = state.combat;
  c.carts.ally.maxHp = c.carts.ally.hp = 50000; c.carts.ally.cannon = undefined;
  if (c.commanders?.ally) c.commanders.ally.nextWaveAt = Infinity;
  for (let i = 0; i < 24000 && !c.boss; i++) { removeMinions(c); state.advance(COMBAT_STEP); }
  assert.ok(c.boss); c.boss.hp = 0; state.advance(COMBAT_STEP);
  assert.equal(state.rescuing, true); assert.equal(state.action('pause'), true);
  const time = state.debrisTime; state.advance(1); assert.equal(state.debrisTime, time);
  state.action('resume');
  for (let i = 0; i < 100 && state.phase !== 'won'; i++) state.advance(.1);
  assert.equal(state.phase, 'won'); assert.equal(state.outcome, 'already-recruited'); assert.equal(unlocks, 0);
});


test('real third-chapter combat applies all three boss skills to each hero position', () => {
  for (const slot of GENERAL_SLOTS.filter(slot => slot.team === 'ally')) {
    const combat = new StoryCombat([{ id: slot.id, team: 'ally', x: slot.x, y: slot.y,
      hero: 'hero-lu-bu', troop: 'lancer', maxHp: 100000 }], rng, false, DEMON_LUBU_EPISODE, []);
    waitForBoss(combat);
    const hero = combat.soldiers.find(unit => unit.id === slot.id)!;
    assert.ok(hero, slot.id);
    assert.deepEqual({ x: combat.boss!.x, y: combat.boss!.y }, { x: 360, y: 550 });
    // Keep the actors alive so the normal fixed-step damage pipeline can exercise the full rotation.
    hero.hp = hero.maxHp = 100000;
    combat.boss!.hp = combat.boss!.maxHp = 1000000;
    const hits = new Map<number, { kind: string | undefined; damage: number }>();
    for (let i = 0; i < Math.ceil(13 / COMBAT_STEP); i++) {
      combat.step();
      for (const hit of combat.impacts) if (hit.demonLubuImpact && hit.targetId === hero.id)
        if (!hits.has(hit.at)) hits.set(hit.at, { kind: combat.demonLubuSkills.cast?.kind, damage: hit.damage });
    }
    assert.deepEqual([...hits.values()], [
      { kind: 'slam', damage: 210 }, { kind: 'roar', damage: 110 }, { kind: 'horses', damage: 85 },
    ], slot.id);
    assert.equal(hero.hp, 100000 - 210 - 110 - 85, slot.id);
  }
});


test('actual hero attacks trigger the damage-based retreat and boss keeps fighting', () => {
  const slot = GENERAL_SLOTS.find(slot => slot.id === 'ally-general-3')!;
  const combat = new StoryCombat([{ id: slot.id, team: 'ally', x: slot.x, y: slot.y,
    hero: 'hero-lu-bu', troop: 'lancer', maxHp: 100000 }], rng, false, DEMON_LUBU_EPISODE, []);
  waitForBoss(combat);
  const boss = combat.boss!, hero = combat.soldiers.find(unit => unit.id === slot.id)!;
  hero.hp = hero.maxHp = 100000;
  let landingHp: number | undefined;
  for (let i = 0; i < Math.ceil(90 / COMBAT_STEP) && !combat.demonLubuSkills.teleport && !combat.result; i++) {
    combat.step();
    if (landingHp === undefined && combat.demonLubuSkills.cast?.kind === 'slam' && combat.demonLubuSkills.cast.applied)
      landingHp = boss.hp;
  }
  assert.ok(landingHp !== undefined);
  const teleport = combat.demonLubuSkills.teleport;
  assert.ok(teleport, 'real attacks must cause a retreat');
  assert.ok(landingHp - boss.hp >= boss.maxHp * .05);
  assert.deepEqual({ x: boss.x, y: boss.y }, { x: 360, y: 550 });
  assert.ok(Math.hypot(teleport.from.x - hero.x, teleport.from.y - hero.y) < 150);
  let attackedAgain = false;
  for (let i = 0; i < Math.ceil(9 / COMBAT_STEP) && !combat.result; i++) {
    combat.step();
    if (combat.impacts.some(hit => hit.demonLubuImpact && hit.targetId === hero.id && hit.at > teleport.at)) attackedAgain = true;
  }
  assert.ok(attackedAgain, 'boss must continue hitting the hero after retreat');
});


test('rift entrance is pauseable, untargetable, and hands off once to the boss at the same anchor', () => {
  const state = new StoryState(DEMON_LUBU_EPISODE, [], () => {}, rng);
  state.action('start');
  const combat = state.combat;
  combat.carts.ally.hp = combat.carts.ally.maxHp = 100000;
  combat.carts.ally.cannon = undefined;
  if (combat.commanders?.ally) combat.commanders.ally.nextWaveAt = Infinity;
  for (let i = 0; i < 24000 && !combat.demonLubuEntrance; i++) { removeMinions(combat); state.advance(COMBAT_STEP); }
  assert.ok(combat.demonLubuEntrance);
  assert.equal(combat.stage, 'arrival'); assert.equal(combat.boss, undefined);
  const before = combat.demonLubuEntrance, time = combat.elapsed;
  state.action('pause'); state.advance(1);
  assert.equal(combat.elapsed, time); assert.deepEqual(combat.demonLubuEntrance, before);
  state.action('resume');
  for (let i = 0; i < Math.ceil(DEMON_LUBU_ENTRANCE.duration / COMBAT_STEP) + 5 && !combat.boss; i++) {
    state.advance(COMBAT_STEP);
    assert.ok(!combat.boss || combat.stage === 'form-one');
    if (!combat.boss) assert.equal(combat.demonLubuSkills.cast, undefined);
  }
  assert.ok(combat.boss); assert.equal(combat.demonLubuEntrance, undefined);
  assert.deepEqual({ x: combat.boss.x, y: combat.boss.y }, { x: 360, y: 550 });
});

test('third chapter overlaps elites with the final wave without skipping remaining enemies', () => {
  const combat = new StoryCombat([], rng, true, DEMON_LUBU_EPISODE, []);
  combat.carts.ally.maxHp = combat.carts.ally.hp = 50000;
  combat.carts.ally.cannon = undefined;
  if (combat.commanders?.ally) combat.commanders.ally.nextWaveAt = Infinity;
  for (let i = 0; i < 24000 && !combat.allEnemiesReleased; i++) { removeMinions(combat); combat.step(); }
  assert.equal(combat.spawnedEnemies, 30);
  const living = combat.soldiers.filter(u => u.team === 'enemy' && !u.storyBossForm && u.hp > 0);
  assert.equal(combat.stage, 'elites');
  assert.ok(living.length > 5 && living.length <= 9, 'elite group overlaps the surviving last batch');
  for (let i = 0; i < 30; i++) combat.step();
  assert.equal(combat.stage, 'elites', 'boss must wait while the previous wave remains');
});
