import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { COMBAT_STEP } from '../src/battle/combat/config.ts';
import { newRecruitFrame } from '../src/battle/new-recruits.ts';
import { BattleState } from '../src/battle/state.ts';
import { ChallengeState } from '../src/challenge/state.ts';
import { BRAWLER_EPISODE, LAB_EPISODE, StoryState } from '../src/story/episode.ts';
import { BRAWLER_MINIONS, BRAWLER_MINION_WALKS, STORY_RESOURCES } from '../src/story/assets.ts';
import { wechatAssetPackage } from '../src/platform/wechat-package.ts';

const directions = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'] as const;
const makeStory = (episode: typeof BRAWLER_EPISODE | typeof LAB_EPISODE) => {
  const state = new StoryState(episode, [], () => {}, () => .4);
  assert.equal(state.action('start'), true);
  return state;
};
const collect = (state: StoryState) => {
  const seen = new Map<string, (typeof state.combat.soldiers)[number]>();
  for (let i = 0; i < 4000 && state.combat.stage !== 'form-one'; i++) {
    state.advance(.1);
    for (const unit of state.combat.soldiers) {
      if (unit.team === 'enemy' && !unit.storyBossForm && !unit.hero) { seen.set(unit.id, unit); unit.hp = 0; }
    }
  }
  return [...seen.values()];
};
test('arena waves and elites have exactly the two arena appearances; boss and laboratory do not', () => {
  const state = makeStory(BRAWLER_EPISODE), units = collect(state);
  assert.equal(state.combat.stage, 'form-one');
  assert.equal(units.filter(u => !u.elite).length, 28 + BRAWLER_EPISODE.elite.escorts);
  assert.equal(units.filter(u => u.elite).length, 2);
  assert.deepEqual(new Set(units.map(u => u.storyBrawlerMinion)), new Set(['boxer', 'guard']));
  assert.ok(units.every(u => u.storyBrawlerMinion && !u.storyZombie && u.recruitKind && u.stats));
  assert.ok(state.combat.boss && !state.combat.boss.storyBrawlerMinion);
  assert.ok(state.combat.soldiers.filter(u => u.team === 'ally').every(u => !u.storyBrawlerMinion));
  assert.ok(collect(makeStory(LAB_EPISODE)).every(u => !u.storyBrawlerMinion));
});
test('arena sprites are not assigned in battle or challenge modes', () => {
  const challenge = new ChallengeState(() => .4); challenge.action('start');
  for (let i = 0; i < 12 / COMBAT_STEP; i++) challenge.advance(COMBAT_STEP);
  assert.ok(challenge.combat.soldiers.some(u => u.team === 'enemy'));
  assert.ok(challenge.combat.soldiers.every(u => !u.storyBrawlerMinion));
  const battle = new BattleState(); battle.action('start');
  for (let i = 0; i < 2 / COMBAT_STEP; i++) battle.advance(COMBAT_STEP);
  assert.ok(battle.combat.soldiers.length > 0);
  assert.ok(battle.combat.soldiers.every(u => !u.storyBrawlerMinion));
});
test('four arena images are real registered PNGs in the story package, without duplicate paths', () => {
  const paths = [...Object.values(BRAWLER_MINIONS), ...Object.values(BRAWLER_MINION_WALKS)];
  assert.equal(new Set(paths).size, 4);
  for (const path of paths) {
    const bytes = readFileSync(path);
    assert.deepEqual([...bytes.subarray(0, 8)], [137,80,78,71,13,10,26,10]);
    assert.equal(bytes.readUInt32BE(16), 736); assert.equal(bytes.readUInt32BE(20), 1216);
    const entries = STORY_RESOURCES.filter(resource => resource.path === path);
    assert.equal(entries.length, 1); assert.equal(entries[0].mime, 'image/png'); assert.equal(entries[0].group, 'story');
    assert.equal(wechatAssetPackage(path), 'story-assets');
  }
});
test('both arena fighters use all eight directional walk frames, attack phases and stable feet', () => {
  const state = makeStory(BRAWLER_EPISODE);
  for (let i = 0; i < 30 / COMBAT_STEP && state.combat.spawnedEnemies < 4; i++) state.advance(COMBAT_STEP);
  for (const role of ['boxer', 'guard'] as const) {
    const unit = state.combat.soldiers.find(u => u.storyBrawlerMinion === role)!; assert.ok(unit);
    const attack = {} as CanvasImageSource, walk = {} as CanvasImageSource;
    const art = { storyBrawlerMinions: { [role]: attack }, storyBrawlerMinionWalks: { [role]: walk } };
    unit.entry = undefined; unit.airborne = false; unit.knockback = undefined; unit.swingAt = undefined;
    unit.mode = 'chasing'; unit.strikeUntil = 0;
    for (const [row, facing] of directions.entries()) {
      unit.troopDisplay = { facing, pendingAt: 0, distance: 0, lastWalkAt: 10 };
      for (let col = 0; col < 4; col++) {
        unit.walkDistance = col * 8;
        const frame = newRecruitFrame(art, unit, 10)!;
        assert.equal(frame.image, walk); assert.equal(frame.sourceX, col * 184); assert.equal(frame.sourceY, row * 152);
        assert.deepEqual(frame.cell, { w: 184, h: 152, footX: 92, footY: 126 });
        assert.deepEqual(newRecruitFrame(art, unit, 10), frame);
      }
    }
    unit.mode = 'windup'; unit.swingAt = 10.01; assert.equal(newRecruitFrame(art, unit, 10)?.image, attack);
    unit.mode = 'chasing'; unit.swingAt = undefined; unit.strikeUntil = 11; assert.equal(newRecruitFrame(art, unit, 10)?.image, attack);
    unit.strikeUntil = 0; unit.airborne = true; assert.equal(newRecruitFrame(art, unit, 10)?.image, attack);
  }
});
