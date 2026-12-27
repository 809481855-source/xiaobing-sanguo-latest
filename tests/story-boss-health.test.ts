import assert from 'node:assert/strict';
import test from 'node:test';
import { HUD_SPRITES } from '../src/battle/art.ts';
import type { Art } from '../src/battle/art.ts';
import { TROOP_HEALTH_BAR_WIDTH } from '../src/battle/battle-ui.ts';
import { COMBAT_STEP } from '../src/battle/combat/config.ts';
import { applyDamage, trailingTroopHp, usesTroopHealthBar } from '../src/battle/combat/damage.ts';
import { drawField } from '../src/battle/field.ts';
import { battleLayout } from '../src/battle/layout.ts';
import { challengeLayout, drawChallengeHud } from '../src/challenge/hud.ts';
import { localBossHpTuningEnabled } from '../src/platform/local-story-boss-hp.ts';
import { readStoryBossHpOverrides, STORY_BOSS_HP } from '../src/story/boss-health.ts';
import { BRAWLER_EPISODE, LAB_EPISODE, StoryState } from '../src/story/episode.ts';
import type { StoryEpisode } from '../src/story/episode.ts';
import type { StoryBossHpOverrides } from '../src/story/boss-health.ts';

function scene(episode: StoryEpisode, overrides?: StoryBossHpOverrides) {
  const state = new StoryState(episode, [], () => {}, () => .3, () => .3, undefined, overrides);
  const c = state.combat;
  state.action('start');
  const holdFire = () => {
    c.carts.ally.cannon = undefined;
    c.commanders!.ally.nextWaveAt = Infinity;
    for (const unit of c.soldiers) if (unit.team === 'ally') unit.readyAt = Infinity;
  };
  holdFire();
  for (let step = 0; step < 60 * 120 && !c.boss; step++) {
    for (const soldier of c.soldiers) if (soldier.team === 'enemy') {
      soldier.hp = 0; soldier.fallAt = c.elapsed;
    }
    state.advance(COMBAT_STEP);
  }
  assert.ok(c.boss, 'reach the real boss through the enemy waves and entrance');
  return state;
}

test('story forms start at the configured real HP integers, with no ratio or percentage scaling', () => {
  assert.deepEqual(STORY_BOSS_HP, { scientistFirst: 2200, scientistSecond: 3000, brawler: 5500, demonLubu: 8500 });
  const overrides = { scientistFirst: 827, scientistSecond: 1777, brawler: 2399 };
  for (const values of [undefined, overrides]) {
    const lab = scene(LAB_EPISODE, values).combat;
    const one = values?.scientistFirst ?? 2200, two = values?.scientistSecond ?? 3000;
    assert.deepEqual([lab.boss!.hp, lab.boss!.maxHp, lab.boss!.stats.maxHp], [one, one, one]);
    lab.boss!.hp = 0;
    for (let n = 0; n < 120 && lab.boss!.storyBossForm === 1; n++) lab.step();
    assert.equal(lab.boss!.storyBossForm, 2);
    assert.deepEqual([lab.boss!.hp, lab.boss!.maxHp, lab.boss!.stats.maxHp], [two, two, two]);
    const brawler = scene(BRAWLER_EPISODE, values).combat.boss!;
    const three = values?.brawler ?? 5500;
    assert.deepEqual([brawler.hp, brawler.maxHp, brawler.stats.maxHp], [three, three, three]);
  }
});

test('local settings accept only known positive integer HP entries and cannot affect hosted clients', () => {
  assert.deepEqual(readStoryBossHpOverrides({ scientistFirst: 0, scientistSecond: 100.5, brawler: '902' }), {});
  assert.deepEqual(readStoryBossHpOverrides({ scientistFirst: 1, scientistSecond: 1_000_001, brawler: 902, other: 31 }),
    { scientistFirst: 1, brawler: 902 });
  assert.deepEqual(readStoryBossHpOverrides(Object.create({ brawler: 100 })), {});
  assert.equal(localBossHpTuningEnabled({ hostname: '127.0.0.1', protocol: 'http:', port: '5195' }), true);
  assert.equal(localBossHpTuningEnabled({ hostname: 'localhost', protocol: 'http:', port: '5196' }), false);
  assert.equal(localBossHpTuningEnabled({ hostname: 'example.test', protocol: 'https:', port: '5195' }), false);
  assert.equal(usesTroopHealthBar({ hero: 'hero-brawler' }), false);
});

test('both bosses use a fixed 2.5× troop bar under progress, with the shared white damage trail', () => {
  const art = { hud: Object.fromEntries(Object.keys(HUD_SPRITES).map(key => [key, { key }])),
    storyBodies: { 1: {}, 2: {} }, brawlerStills: {} } as unknown as Art;
  const calls: { key: string; args: number[] }[] = [];
  const ctx = new Proxy({
    drawImage(image: { key: string }, ...args: number[]) { if (image.key) calls.push({ key: image.key, args }); },
    createLinearGradient: () => ({ addColorStop() {} }),
  }, { get: (target, key) => key in target ? Reflect.get(target, key) : () => {} }) as unknown as CanvasRenderingContext2D;
  const troopBars = () => calls.filter(call => call.key.startsWith('troop-hp-'));
  const view = { width: 360, height: 800, dpr: 1 };
  const layout = battleLayout(view);
  for (const ep of [LAB_EPISODE, BRAWLER_EPISODE]) {
    const state = scene(ep);
    const c = state.combat, boss = c.boss!, before = boss.hp, at = c.elapsed;
    const drawHud = () => { calls.length = 0; drawChallengeHud(ctx, art, view, state); return troopBars(); };
    const [first] = drawHud();
    assert.deepEqual(troopBars().map(call => call.key), ['troop-hp-base', 'troop-hp-enemy'], 'full HP is visible before the first hit');
    const [barX, barY, barW, barH] = first.args.slice(-4);
    const { bar } = challengeLayout(view, state);
    assert.equal(barX + barW / 2, bar.x + bar.w / 2);
    assert.ok(barY > bar.y + bar.h, 'fixed under the story progress bar');
    assert.equal(barW, TROOP_HEALTH_BAR_WIDTH.standard * 2.5 * layout.scale);
    assert.equal(barH, HUD_SPRITES['troop-hp-base'].h * layout.scale);

    applyDamage([{ target: boss, team: 'ally', kind: 'arrow', amount: 137 }], c.impacts, c.deaths, c.shellMisses, at, () => .3);
    assert.equal(boss.hp, before - 137);
    assert.equal(trailingTroopHp(boss, at), before);
    const marks = drawHud();
    assert.deepEqual(marks.map(call => call.key), ['troop-hp-base', 'troop-hp-enemy', 'troop-hp-loss']);
    const [, fill, loss] = marks.map(call => call.args.slice(-4));
    assert.ok(Math.abs(fill[2] - 111 * layout.scale * boss.hp / boss.maxHp) < 1e-8);
    assert.ok(Math.abs(loss[2] - 111 * layout.scale * 137 / boss.maxHp) < 1e-8);
    assert.ok(Math.abs(loss[0] - (fill[0] + fill[2])) < 1e-8);
    calls.length = 0;
    drawField(ctx, art, state, layout, view);
    assert.equal(troopBars().length, 0, 'no duplicate bar over the boss');

    assert.equal(state.action('pause'), true);
    state.advance(.25);
    assert.deepEqual(drawHud(), marks, 'pause retains a fixed HUD and freezes its trail');
    assert.equal(state.action('resume'), true);
    for (let i = 0; i < 90; i++) state.advance(COMBAT_STEP);
    assert.ok(c.elapsed > boss.healthBarUntil!, 'the small troop hit-only deadline has elapsed');
    boss.y += 130;
    assert.deepEqual(drawHud().map(call => call.key), ['troop-hp-base', 'troop-hp-enemy']);
    assert.deepEqual(troopBars()[0].args.slice(-4), [barX, barY, barW, barH], 'does not follow movement');

    boss.hp = 0;
    state.advance(COMBAT_STEP);
    if (ep.id === 'lost-laboratory') {
      assert.equal(c.stage, 'transform');
      assert.deepEqual(drawHud().map(call => call.key), ['troop-hp-base'], 'empty through the change of forms');
      for (let n = 0; n < 120 && c.stage === 'transform'; n++) state.advance(COMBAT_STEP);
      assert.equal(c.boss!.storyBossForm, 2);
      assert.deepEqual(drawHud().map(call => call.key), ['troop-hp-base', 'troop-hp-enemy']);
      c.boss!.hp = 0;
      state.advance(COMBAT_STEP);
    }
    assert.equal(c.stage, 'rescue');
    assert.deepEqual(drawHud(), [], 'final defeat removes the bar for the rescue scene');
  }
});

test('the fatal boss hit remains visible during treatment and its white bar freezes on pause', () => {
  const state = scene(BRAWLER_EPISODE), c = state.combat, boss = c.boss!;
  const art = { hud: Object.fromEntries(Object.keys(HUD_SPRITES).map(key => [key, { key }])) } as unknown as Art;
  const calls: { key: string; args: number[] }[] = [];
  const ctx = new Proxy({ drawImage(image: { key: string }, ...args: number[]) { if (image.key) calls.push({ key: image.key, args }); },
    createLinearGradient: () => ({ addColorStop() {} }) },
    { get: (target, key) => key in target ? Reflect.get(target, key) : () => {} }) as unknown as CanvasRenderingContext2D;
  applyDamage([{ target: boss, team: 'ally', kind: 'arrow', amount: boss.hp }], c.impacts, c.deaths, c.shellMisses, c.elapsed, () => .3);
  state.advance(COMBAT_STEP);
  assert.equal(c.stage, 'rescue');
  const view = { width: 360, height: 800, dpr: 1 };
  const loss = () => { calls.length = 0; drawChallengeHud(ctx, art, view, state); return calls.filter(c => c.key === 'troop-hp-loss').map(c => c.args); };
  const before = loss(); assert.equal(before.length, 1);
  assert.equal(state.action('pause'), true); state.advance(.25); assert.deepEqual(loss(), before);
  assert.equal(state.action('resume'), true); state.advance(.2); assert.equal(loss().length, 1);
  state.advance(.25); state.advance(.2); assert.equal(loss().length, 0);
});
