import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { COMBAT_STEP } from '../src/battle/combat/config.ts';
import { newRecruitFrame } from '../src/battle/new-recruits.ts';
import { STORY_RESOURCES, STORY_ZOMBIE_WALKS } from '../src/story/assets.ts';
import { LAB_EPISODE, StoryState } from '../src/story/episode.ts';

function laboratoryUnits() {
  const state = new StoryState(LAB_EPISODE, [], () => {}, () => .4);
  state.action('start');
  for (let n = 0; n < 30 / COMBAT_STEP && state.combat.spawnedEnemies < 4; n++) state.advance(COMBAT_STEP);
  return state.combat.soldiers.filter(unit => unit.storyZombie);
}

test('story walk images are registered PNG atlases with the eight-direction layout', () => {
  for (const path of Object.values(STORY_ZOMBIE_WALKS)) {
    const image = readFileSync(path);
    assert.deepEqual([...image.subarray(0, 8)], [137,80,78,71,13,10,26,10]);
    assert.equal(image.readUInt32BE(16), 736);
    assert.equal(image.readUInt32BE(20), 1216);
    assert.ok(STORY_RESOURCES.some(entry => entry.path === path && entry.group === 'story' && entry.mime === 'image/png'));
  }
});

test('both zombies walk in eight directions using distance and return to attack or idle without changing combat', () => {
  const units = laboratoryUnits();
  const directions = ['north','north-east','east','south-east','south','south-west','west','north-west'] as const;
  for (const role of ['researcher', 'technician'] as const) {
    const unit = units.find(value => value.storyZombie === role)!;
    assert.ok(unit);
    const attack = {} as CanvasImageSource, walk = {} as CanvasImageSource;
    const art = { storyZombies: { [role]: attack }, storyZombieWalks: { [role]: walk } };
    unit.entry = undefined; unit.airborne = false; unit.knockback = undefined; unit.swingAt = undefined;
    unit.mode = 'chasing'; unit.strikeUntil = 0;
    for (const [row, facing] of directions.entries()) {
      unit.troopDisplay = { facing, pendingAt: 0, distance: 0, lastWalkAt: 10 };
      for (let col = 0; col < 4; col++) {
        unit.walkDistance = col * 8;
        const frame = newRecruitFrame(art, unit, 10)!;
        assert.equal(frame.image, walk);
        assert.equal(frame.sourceX, col * 184);
        assert.equal(frame.sourceY, row * 152);
        assert.deepEqual(frame.cell, { w: 184, h: 152, footX: 92, footY: 126 });
        assert.deepEqual(newRecruitFrame(art, unit, 10), frame, 'paused state does not advance');
      }
    }
    unit.mode = 'windup'; unit.swingAt = 10.01;
    assert.equal(newRecruitFrame(art, unit, 10)?.image, attack);
    unit.mode = 'chasing'; unit.swingAt = undefined; unit.strikeUntil = 11;
    assert.equal(newRecruitFrame(art, unit, 10)?.image, attack);
    unit.strikeUntil = 0; unit.airborne = true;
    assert.equal(newRecruitFrame(art, unit, 10)?.image, attack);
    unit.airborne = false; unit.troopDisplay!.lastWalkAt = -Infinity;
    assert.equal(newRecruitFrame(art, unit, 10)?.image, attack);
    unit.troopDisplay!.lastWalkAt = 10;
    assert.equal(newRecruitFrame({ storyZombies: { [role]: attack } }, unit, 10)?.image, attack, 'missing walk stays on standing pose');
  }
});