import assert from 'node:assert/strict';
import test from 'node:test';
import type { Art } from '../src/battle/art.ts';
import { collectCoinDraws } from '../src/battle/coin-fx.ts';
import { bossCoinGoldFlash } from '../src/battle/boss-coin-shower.ts';
import { COIN_TIME, COMBAT_STEP } from '../src/battle/combat/config.ts';
import type { Damage } from '../src/battle/combat/model.ts';
import { bossCoinVisualAt, hasActiveCoinDrops } from '../src/battle/combat/presentation.ts';
import { BossCoinRewards, BOSS_COIN_BURST } from '../src/story/boss-coin-rewards.ts';
import { BRAWLER_EPISODE, LAB_EPISODE, StoryCombat } from '../src/story/episode.ts';

class CoinCombat extends StoryCombat {
  private queued: Damage[] = [];

  constructor(episode: ConstructorParameters<typeof StoryCombat>[3] = LAB_EPISODE) {
    super([], () => .5, true, episode, []);
    while (this.deploying) this.step();
  }

  enemy(form?: 1 | 2, maxHp = 300) {
    const unit = this.roster.spawnRecruit({ team: 'enemy', troop: 'guard', storyBossForm: form, anchored: true, x: 360, y: 800 },
      this.elapsed, undefined, { maxHp, damage: 0, radius: 31 });
    unit.readyAt = Infinity;
    if (form) {
      this.stage = form === 1 ? 'form-one' : 'form-two';
      this.boss = unit;
    }
    return unit;
  }

  strike(...hits: Damage[]) {
    this.queued.push(...hits);
    const before = this.progression!.coins;
    this.step();
    return this.progression!.coins - before;
  }

  // Run exact damage contacts through the production fixed step, independently of enemy AI.
  protected override beforeAttacks() {}
  protected override appendModeDamage(damage: Damage[]) { damage.push(...this.queued.splice(0)); }
}

const hit = (target: Damage['target'], amount: number, kind: Damage['kind'] = 'melee'): Damage =>
  ({ target, amount, kind, team: 'ally' });
const checkRange = (coins: number) => assert.ok(Number.isInteger(coins) && coins >= 1 && coins <= 4, `out of range: ${coins}`);

test('story mobs drop on defeat only; each actual Boss hit pays separately, including same-step hits', () => {
  const combat = new CoinCombat();
  const mob = combat.enemy();
  assert.equal(combat.strike(hit(mob, 1)), 0);
  checkRange(combat.strike(hit(mob, 300)));
  assert.equal(combat.bossHitCoins.length, 0);
  assert.equal(combat.defeatedEnemies, 1);

  const boss = combat.enemy(1);
  const paid = combat.strike(hit(boss, 2), hit(boss, 0), hit(boss, 2, 'arrow'), hit(boss, 2, 'shell'));
  assert.equal(boss.hp, 294);
  assert.equal(combat.defeatedEnemies, 1, 'hit rewards are not kill records');
  const drops = combat.bossHitCoins;
  assert.equal(drops.length, 3);
  assert.equal(new Set(drops.map(drop => drop.id)).size, 3);
  assert.equal(paid, drops.reduce((total, drop) => total + drop.coins, 0));
  for (const drop of drops) {
    checkRange(drop.coins);
    assert.deepEqual({ x: drop.x, y: drop.y, at: drop.at }, { x: boss.x, y: boss.y, at: combat.elapsed });
  }
  assert.equal(combat.strike(), 0, 'a visible hit left over from the last tick cannot pay again');
  assert.equal(drops.length, 3);
});

test('both forms pay; a killing blow and following overkill never pay twice', () => {
  const combat = new CoinCombat();
  for (const form of [1, 2] as const) {
    const boss = combat.enemy(form);
    const paid = combat.strike(hit(boss, 1), hit(boss, 300), hit(boss, 999));
    const liveHitDrops = combat.bossHitCoins.filter(drop => drop.at === combat.elapsed);
    const death = combat.deaths.find(event => event.id === boss.id)!;
    const ordinary = liveHitDrops.filter(drop => !drop.burst);
    assert.ok(ordinary.length <= 1, 'there is never an ordinary payout for the lethal hit or overkill');
    if (ordinary.length) checkRange(ordinary[0].coins);
    checkRange(death.coins!);
    assert.equal(paid, liveHitDrops.reduce((total, drop) => total + drop.coins, death.coins!));
    assert.equal(combat.defeatedEnemies, form);
    assert.equal(combat.impacts.filter(event => event.at === combat.elapsed && event.targetId === boss.id).length, 2);
  }
  assert.equal(combat.result, 'won');
});

test('all four amounts can occur and rendering uses the awarded count, then expires', () => {
  const combat = new CoinCombat();
  const boss = combat.enemy(1);
  const payout = combat.strike(...Array.from({ length: 32 }, () => hit(boss, 1)));
  assert.deepEqual(new Set(combat.bossHitCoins.map(drop => drop.coins)), new Set([1, 2, 3, 4]));
  assert.equal(combat.bossHitCoins.length, 32);
  const art = { 'coin-drop': {} } as Art;
  let drawn = 0;
  const noop = () => {};
  const ctx = { save: noop, restore: noop, beginPath: noop, ellipse: noop, fill: noop, translate: noop,
    rotate: noop, scale: noop, drawImage: () => { drawn++; } } as unknown as CanvasRenderingContext2D;
  const state = { combat, phase: 'running' as const, elapsed: combat.elapsed, compactEffects: true, debrisTime: combat.elapsed + .25 };
  assert.equal(hasActiveCoinDrops(state), true);
  for (const actor of collectCoinDraws(ctx, art, state, state.debrisTime)) actor.draw();
  assert.equal(drawn, payout);
  state.debrisTime = combat.elapsed + COIN_TIME;
  assert.equal(hasActiveCoinDrops(state), false);
  assert.equal(collectCoinDraws(ctx, art, state, state.debrisTime).length, 0);
  combat.stage = 'transform';
  while (combat.elapsed < state.debrisTime) combat.step();
  assert.equal(combat.bossHitCoins.length, 0);
});


test('rare payouts are two or three per completed fight, stay spaced, and use the entire 30–60 integer band', () => {
  const n = new Set<number>(), amounts = new Set<number>();
  for (let seed = 0; seed < 200; seed++) {
    const schedule = new BossCoinRewards();
    const at: number[] = [];
    for (let i = 1; i <= 100; i++) {
      assert.equal(schedule.hit(0, 1000, i, String(seed), false), undefined);
      const paid = schedule.hit(10, 1000, i, String(seed), i === 100) ?? [];
      for (const reward of paid) {
        assert.equal(reward.delay, 0);
        assert.ok(i - (at.at(-1) ?? -Infinity) >= BOSS_COIN_BURST.cooldown);
        at.push(i);
        amounts.add(reward.coins);
      }
    }
    assert.ok(at[0] >= 21 && at[0] <= 33, 'no early jackpot; first trigger varies with the seed');
    assert.ok(at[1] >= 56 && at[1] <= 72);
    assert.equal(schedule.hit(1000, 1000, 101, String(seed), true), undefined, 'not repeatable after all rewards');
    n.add(at.length);
  }
  assert.deepEqual([...n].sort(), [2, 3]);
  assert.deepEqual([...amounts].sort((a, b) => a - b), Array.from({ length: 31 }, (_, i) => 30 + i));
});

test('actual boss contacts credit the wallet once, across forms, even on a very fast finish', () => {
  for (const episode of [LAB_EPISODE, BRAWLER_EPISODE]) {
    const combat = new CoinCombat(episode);
    const one = combat.enemy(1, episode.firstForm.maxHp);
    const opening = combat.strike(hit(one, 1));
    checkRange(opening);
    if (episode.id === 'lost-laboratory') {
      combat.strike(hit(one, one.hp));
      const bursts = combat.bossHitCoins.filter(drop => drop.burst);
      assert.equal(bursts.length, 1, 'the first guaranteed burst can be earned in form one');
    }
    const boss = episode.id === 'lost-laboratory' ? combat.enemy(2, episode.secondForm.maxHp) : one;
    const total = combat.strike(hit(boss, boss.hp), hit(boss, 99));
    const bonuses = combat.bossHitCoins.filter(drop => drop.burst);
    assert.ok(bonuses.length === 2 || bonuses.length === 3);
    assert.ok(bonuses.every(drop => drop.coins >= 30 && drop.coins <= 60));
    const presentTick = bonuses.filter(drop => drop.at === combat.elapsed);
    const defeat = combat.deaths.find(death => death.id === boss.id)!;
    assert.equal(total, presentTick.reduce((sum, drop) => sum + drop.coins, defeat.coins!));
    assert.equal(combat.result, 'won');
    assert.equal(combat.strike(), 0);
    assert.equal(combat.bossHitCoins.filter(drop => drop.burst).length, bonuses.length);
    const live = bonuses.map(bossCoinVisualAt);
    assert.ok(live.every((time, i) => i === 0 || time - live[i - 1] + 1e-8 >= BOSS_COIN_BURST.catchupGap));
  }
});

test('gold pulse is exclusive to the burst Boss, throws the real awarded count, and renders only one amount', () => {
  const combat = new CoinCombat(BRAWLER_EPISODE);
  const boss = combat.enemy(1, 5500);
  combat.strike(hit(boss, 1900));
  const burst = combat.bossHitCoins.find(drop => drop.burst)!;
  assert.ok(burst);
  const start = bossCoinVisualAt(burst);
  assert.equal(bossCoinGoldFlash(combat.bossHitCoins, boss.id, start - COMBAT_STEP), undefined);
  assert.equal(bossCoinGoldFlash(combat.bossHitCoins, 'another-boss', start), undefined);
  assert.equal(bossCoinGoldFlash(combat.bossHitCoins, boss.id, start)?.tone, 'gold');
  assert.equal(bossCoinGoldFlash(combat.bossHitCoins, boss.id, start + .34), undefined);
  const image = {} as CanvasImageSource;
  const art = { 'coin-drop': image } as Art;
  const state = { combat, phase: 'running' as const, elapsed: combat.elapsed, compactEffects: true, debrisTime: start + .28 };
  let thrown = 0, observed = 0;
  const labels: string[] = [];
  const ctx = new Proxy({ globalAlpha: 1,
    drawImage(sprite: CanvasImageSource) { assert.equal(sprite, image); thrown++; },
    fillText(text: string) { labels.push(text); },
  }, { get: (target, key) => key in target ? Reflect.get(target, key) : () => {} }) as unknown as CanvasRenderingContext2D;
  const render = (time: number) => {
    state.debrisTime = time;
    for (const actor of collectCoinDraws(ctx, art, state, time, () => { observed++; })) actor.draw();
  };
  render(state.debrisTime);
  assert.equal(thrown, burst.coins);
  assert.equal(observed, 0, 'the regular coin-caption channel is not double-fed');
  assert.deepEqual(labels, ['暴金币', `+${burst.coins}`]);
  assert.equal(combat.progression?.coins, 30 + burst.coins);
  thrown = 0; labels.length = 0;
  render(start + 2);
  assert.equal(thrown, 0);
  assert.deepEqual(labels, []);
  assert.equal(hasActiveCoinDrops(state), false);
});
