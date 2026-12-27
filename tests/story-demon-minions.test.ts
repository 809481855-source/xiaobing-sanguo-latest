import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { COMBAT_STEP } from '../src/battle/combat/config.ts';
import { newRecruitFrame, recruitVisualScale } from '../src/battle/new-recruits.ts';
import { BattleState } from '../src/battle/state.ts';
import { ChallengeState } from '../src/challenge/state.ts';
import { DEMON_LUBU_EPISODE, BRAWLER_EPISODE, LAB_EPISODE, StoryState } from '../src/story/episode.ts';
import { DEMON_MINIONS, DEMON_MINION_WALKS, STORY_RESOURCES } from '../src/story/assets.ts';
import { wechatAssetPackage } from '../src/platform/wechat-package.ts';

const directions = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'] as const;
const makeStory = (episode = DEMON_LUBU_EPISODE) => {
  const state = new StoryState(episode, [], () => {}, () => .4);
  assert.equal(state.action('start'), true); return state;
};
function collect(state: StoryState) {
  const seen = new Map<string, (typeof state.combat.soldiers)[number]>();
  for (let i = 0; i < 4000 && state.combat.stage !== 'form-one'; i++) {
    state.advance(.1);
    for (const unit of state.combat.soldiers) if (unit.team === 'enemy' && !unit.storyBossForm && !unit.hero) {
      seen.set(unit.id, unit); unit.hp = 0;
    }
  }
  return [...seen.values()];
}

test('third chapter ordinary waves and elites are exclusively two demon looks; boss and allies are not marked', () => {
  const state = makeStory(), units = collect(state);
  assert.equal(state.combat.stage, 'form-one');
  const scheduled = DEMON_LUBU_EPISODE.waves.waves.reduce((sum, wave) => sum + wave.count, 0);
  assert.equal(units.filter(u => !u.elite).length, scheduled + DEMON_LUBU_EPISODE.elite.escorts);
  assert.equal(units.filter(u => u.elite).length, DEMON_LUBU_EPISODE.elite.count);
  assert.deepEqual(new Set(units.map(u => u.storyDemonMinion)), new Set(['shield', 'halberd']));
  assert.ok(units.every(u => u.storyDemonMinion && !u.storyZombie && !u.storyBrawlerMinion && u.recruitKind && u.stats));
  assert.ok(state.combat.boss && !state.combat.boss.storyDemonMinion);
  assert.ok(state.combat.soldiers.filter(u => u.team === 'ally').every(u => !u.storyDemonMinion));
});

test('third chapter looks never appear in other story chapters, challenge or versus', () => {
  for (const episode of [LAB_EPISODE, BRAWLER_EPISODE]) {
    const state = new StoryState(episode, [], () => {}, () => .4); state.action('start');
    assert.ok(collect(state).every(u => !u.storyDemonMinion));
  }
  const challenge = new ChallengeState(() => .4); challenge.action('start');
  for (let i = 0; i < 12 / COMBAT_STEP; i++) challenge.advance(COMBAT_STEP);
  assert.ok(challenge.combat.soldiers.some(u => u.team === 'enemy'));
  assert.ok(challenge.combat.soldiers.every(u => !u.storyDemonMinion));
  const battle = new BattleState(); battle.action('start');
  for (let i = 0; i < 2 / COMBAT_STEP; i++) battle.advance(COMBAT_STEP);
  assert.ok(battle.combat.soldiers.length); assert.ok(battle.combat.soldiers.every(u => !u.storyDemonMinion));
});

test('appearance assignment does not consume combat RNG or alter wave, airdrop, roles or stats', () => {
  function source() { let s = 52, calls = 0; return { random: () => { calls++; return ((s = (Math.imul(1664525, s) + 1013904223) >>> 0) / 2 ** 32); }, calls: () => calls }; }
  const a = source(), b = source();
  const updated = new StoryState(DEMON_LUBU_EPISODE, [], () => {}, a.random);
  const unchanged = new StoryState(DEMON_LUBU_EPISODE, [], () => {}, b.random);
  (unchanged.combat as unknown as { markStoryMinion: (unit: unknown) => void }).markStoryMinion = () => {};
  updated.action('start'); unchanged.action('start');
  let sawAirdrop = false;
  for (let i = 0; i < 22 / COMBAT_STEP; i++) {
    updated.advance(COMBAT_STEP); unchanged.advance(COMBAT_STEP);
    const states = [updated, unchanged].map(state => state.combat.soldiers.map(({ storyDemonMinion: _appearance, ...unit }) => unit));
    assert.deepEqual(states[0], states[1]);
    sawAirdrop ||= updated.combat.soldiers.some(unit => !!unit.entry?.airdrop);
    assert.equal(a.calls(), b.calls());
  }
  assert.ok(updated.combat.spawnedEnemies > 4); assert.ok(sawAirdrop);
});

test('four provisional assets are distinct PNG atlases, uniquely registered in story package', () => {
  const paths = [...Object.values(DEMON_MINIONS), ...Object.values(DEMON_MINION_WALKS)];
  assert.equal(new Set(paths).size, 4);
  for (const path of paths) {
    const bytes = readFileSync(path);
    assert.deepEqual([...bytes.subarray(0,8)], [137,80,78,71,13,10,26,10]);
    assert.equal(bytes.readUInt32BE(16), 736); assert.equal(bytes.readUInt32BE(20), 1216);
    const entries = STORY_RESOURCES.filter(resource => resource.path === path);
    assert.equal(entries.length, 1); assert.equal(entries[0].mime, 'image/png'); assert.equal(entries[0].group, 'story');
    assert.equal(wechatAssetPackage(path), 'story-assets');
  }
});

test('both demon fighters select eight walk directions, four frames, and unchanged attack foot pivot', () => {
  const state = makeStory();
  for (let i=0; i<30 / COMBAT_STEP && state.combat.spawnedEnemies < 4; i++) state.advance(COMBAT_STEP);
  for (const role of ['shield','halberd'] as const) {
    const unit = state.combat.soldiers.find(u => u.storyDemonMinion === role)!; assert.ok(unit);
    const attack = {} as CanvasImageSource, walk = {} as CanvasImageSource;
    const art = { storyDemonMinions: { [role]: attack }, storyDemonMinionWalks: { [role]: walk } };
    assert.equal(recruitVisualScale('troop5', undefined, undefined, role), 1);
    unit.entry = undefined; unit.airborne = false; unit.knockback = undefined; unit.swingAt = undefined;
    unit.mode = 'chasing'; unit.strikeUntil = 0;
    for (const [row, facing] of directions.entries()) {
      unit.troopDisplay = { facing, pendingAt: 0, distance: 0, lastWalkAt: 10 };
      for (let col=0; col<4; col++) {
        unit.walkDistance = col*8; const frame = newRecruitFrame(art, unit, 10)!;
        assert.equal(frame.image, walk); assert.equal(frame.sourceX, col*184); assert.equal(frame.sourceY, row*152);
        assert.deepEqual(frame.cell, { w:184, h:152, footX:92, footY:126 });
        assert.deepEqual(newRecruitFrame(art,unit,10), frame);
      }
    }
    unit.mode='windup'; unit.swingAt=10.01; assert.equal(newRecruitFrame(art,unit,10)?.image, attack);
    unit.mode='chasing'; unit.swingAt=undefined; unit.strikeUntil=11; assert.equal(newRecruitFrame(art,unit,10)?.image, attack);
    unit.strikeUntil=0; unit.airborne=true; assert.equal(newRecruitFrame(art,unit,10)?.image, attack);
  }
});
