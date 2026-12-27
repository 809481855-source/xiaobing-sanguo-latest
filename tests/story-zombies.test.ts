import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync } from 'node:fs';
import { COMBAT_STEP } from '../src/battle/combat/config.ts';
import { newRecruitFrame } from '../src/battle/new-recruits.ts';
import { StoryState, LAB_EPISODE, BRAWLER_EPISODE } from '../src/story/episode.ts';
import { STORY_RESOURCES, STORY_ZOMBIES } from '../src/story/assets.ts';

const seeded = (seed: number) => () => ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 2 ** 32);
function advanceToEnemies(episode: typeof LAB_EPISODE | typeof BRAWLER_EPISODE) {
  const state = new StoryState(episode, [], () => {}, seeded(12));
  assert.equal(state.action('start'), true);
  for (let i = 0; i < 30 / COMBAT_STEP && state.combat.spawnedEnemies < 4; i++) state.advance(COMBAT_STEP);
  assert.ok(state.combat.spawnedEnemies >= 4);
  return state;
}
test('only laboratory story enemies receive alternating zombie visuals without changing their combat roles', () => {
  const lab = advanceToEnemies(LAB_EPISODE);
  const units = lab.combat.soldiers.filter(u => u.team === 'enemy');
  assert.deepEqual(units.slice(0, 4).map(u => u.storyZombie), ['researcher', 'technician', 'researcher', 'technician']);
  assert.ok(units.every(u => u.recruitKind && u.stats && !u.hero));
  assert.ok(lab.combat.soldiers.filter(u => u.team === 'ally').every(u => !u.storyZombie));
  const arena = advanceToEnemies(BRAWLER_EPISODE);
  assert.ok(arena.combat.soldiers.every(u => !u.storyZombie));
});
test('lab-only resources are registered and use the eight-direction atlas without faking walking', () => {
  const state = advanceToEnemies(LAB_EPISODE);
  const unit = state.combat.soldiers.find(u => u.storyZombie === 'researcher')!;
  for (const path of Object.values(STORY_ZOMBIES)) {
    assert.ok(existsSync(path));
    assert.ok(STORY_RESOURCES.some(entry => entry.path === path && entry.group === 'story' && entry.mime === 'image/png'));
  }
  const image = {} as CanvasImageSource;
  const frame = newRecruitFrame({ storyZombies: { researcher: image } }, unit, 0)!;
  assert.equal(frame.image, image);
  assert.deepEqual(frame.cell, { w: 184, h: 152, footX: 92, footY: 126 });
  assert.equal(frame.sourceX, 0);
  assert.ok(frame.sourceY >= 0 && frame.sourceY < 8 * 152);
});
test('laboratory elites use the two zombie appearances and the boss remains unlabelled', () => {
  const state = new StoryState(LAB_EPISODE, [], () => {}, () => .4);
  state.action('start');
  for (let i = 0; i < 2000 && state.combat.stage === 'soldiers'; i++) {
    state.advance(.1);
    for (const unit of state.combat.soldiers) if (unit.team === 'enemy') unit.hp = 0;
  }
  assert.equal(state.combat.stage, 'elites');
  assert.deepEqual(state.combat.soldiers.filter(u => u.elite).map(u => u.storyZombie), ['researcher', 'technician']);
  assert.ok(!state.combat.boss?.storyZombie);
});

test('all eight zombie directions select independent atlas rows', () => {
  const state = advanceToEnemies(LAB_EPISODE);
  const unit = state.combat.soldiers.find(u => u.storyZombie === 'researcher')!;
  const image = {} as CanvasImageSource;
  const directions = ['north','north-east','east','south-east','south','south-west','west','north-west'] as const;
  unit.entry = undefined;
  unit.strikeUntil = 0;
  unit.mode = 'idle';
  for (const [row, facing] of directions.entries()) {
    unit.troopDisplay = { facing, pendingAt: 0, distance: 0, lastWalkAt: -Infinity };
    assert.equal(newRecruitFrame({ storyZombies: { researcher: image } }, unit, 0)?.sourceY, row * 152);
  }
});
