import assert from 'node:assert/strict';
import test from 'node:test';
import type { Art } from '../src/battle/art.ts';
import { collectCoinDraws } from '../src/battle/coin-fx.ts';
import { bossCoinGoldFlash } from '../src/battle/boss-coin-shower.ts';
import { COIN_TIME, COMBAT_STEP } from '../src/battle/combat/config.ts';
import type { Damage } from '../src/battle/combat/model.ts';
import { hasActiveCoinDrops } from '../src/battle/combat/presentation.ts';
import { bossHitCoinReward } from '../src/story/boss-coin-rewards.ts';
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
test('each hit pays one or two coins and independently has a three percent chance of a 10-15 burst', () => {
  const amounts = new Set<number>(), bursts = new Set<number>(); let triggered=0;
  for (let i=0;i<20000;i++) {
    const reward=bossHitCoinReward(`hit:${i}`); amounts.add(reward.coins);
    if (reward.burst) { triggered++; bursts.add(reward.burst); }
  }
  assert.deepEqual([...amounts].sort(),[1,2]);
  assert.ok(triggered > 480 && triggered < 720, String(triggered));
  assert.deepEqual([...bursts].sort((x,y)=>x-y),Array.from({length:6},(_,i)=>10+i));
  assert.deepEqual(bossHitCoinReward('same-hit'), bossHitCoinReward('same-hit'));
});

test('actual hits in both story episodes pay independently and bursts are additional', () => {
  for (const episode of [LAB_EPISODE, BRAWLER_EPISODE]) {
    const combat = new CoinCombat(episode);
    for (const form of (episode.id === 'lost-laboratory' ? [1,2] : [1]) as (1|2)[]) {
      const boss = combat.enemy(form, 10000);
      const before = combat.progression!.coins;
      const paid = combat.strike(...Array.from({length:1000},()=>hit(boss,1)));
      const drops = combat.bossHitCoins.filter(drop => drop.id.startsWith(boss.id+':'));
      const normal=drops.filter(drop=>!drop.burst), bursts=drops.filter(drop=>drop.burst);
      assert.equal(normal.length,1000);
      assert.ok(bursts.length > 15 && bursts.length < 50, String(bursts.length));
      assert.ok(normal.every(drop => drop.coins === 1 || drop.coins === 2));
      assert.ok(bursts.every(drop=>drop.coins>=10 && drop.coins<=15));
      assert.equal(new Set(drops.map(drop => drop.id)).size, drops.length);
      assert.equal(paid, drops.reduce((sum, drop) => sum + drop.coins, 0));
      assert.equal(combat.progression!.coins, before + paid);
      assert.equal(combat.strike(), 0, 'old impacts cannot pay again');
    }
  }
});

test('zero damage, mobs and overkill do not generate boss-hit rewards; defeat reward remains separate', () => {
  const combat = new CoinCombat(); const mob = combat.enemy();
  assert.equal(combat.strike(hit(mob,1)),0); combat.strike(hit(mob,300));
  assert.equal(combat.bossHitCoins.length,0);
  const boss = combat.enemy(1, 10); const paid = combat.strike(hit(boss,0),hit(boss,10),hit(boss,100));
  const drops = combat.bossHitCoins.filter(drop=>drop.id.startsWith(boss.id+':'));
  const death = combat.deaths.find(event=>event.id===boss.id)!;
  assert.equal(drops.filter(drop=>!drop.burst).length,1);
  assert.ok(drops.filter(drop=>drop.burst).length<=1);
  assert.equal(paid, (death.coins ?? 0) + drops.reduce((sum,drop)=>sum+drop.coins,0));
  assert.equal(combat.impacts.filter(event=>event.at===combat.elapsed && event.targetId===boss.id).length,1);
});

test('crowded boss coin visuals are budgeted without changing the credited amount', () => {
  const combat = new CoinCombat(); const boss = combat.enemy(1, 10000);
  const payout = combat.strike(...Array.from({length:100},()=>hit(boss,1)));
  assert.ok(payout > 0);
  const art = { 'coin-drop': {} } as Art;
  let drawn=0; const noop=()=>{};
  const ctx = { save:noop, restore:noop, beginPath:noop, ellipse:noop, fill:noop, translate:noop,
    rotate:noop, scale:noop, strokeText:noop, fillText:noop, drawImage:()=>{drawn++;} } as unknown as CanvasRenderingContext2D;
  const state = { combat, phase:'running' as const, elapsed:combat.elapsed, compactEffects:true, debrisTime:combat.elapsed+.25 };
  for (const actor of collectCoinDraws(ctx,art,state,state.debrisTime)) actor.draw();
  assert.ok(drawn < payout, 'visual budget must not alter wallet credit');
  assert.equal(combat.progression!.coins, 30 + payout);
  state.debrisTime=combat.elapsed+COIN_TIME;
  assert.equal(hasActiveCoinDrops(state),false);
  assert.equal(collectCoinDraws(ctx,art,state,state.debrisTime).length,0);
});
