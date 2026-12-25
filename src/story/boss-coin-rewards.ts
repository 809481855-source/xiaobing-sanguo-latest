/** A roll only controls position in each band and the optional third burst. No combat RNG is consumed. */
function roll(key: string, salt: number) {
  let h = 2166136261 ^ salt;
  for (const char of key) h = Math.imul(h ^ char.charCodeAt(0), 16777619);
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return ((h ^ (h >>> 16)) >>> 0) / 2 ** 32;
}

export const BOSS_COIN_BURST = {
  minCoins: 30, maxCoins: 60, optionalChance: .30, cooldown: 3.2, catchupGap: .77,
} as const;

type Reward = Readonly<{ coins: number; delay: number }>;
type Plan = readonly Readonly<{ threshold: number; coins: number }>[];

/** One instance per battle, not per form. Only applied damage can advance the plan. */
export class BossCoinRewards {
  private plan?: Plan;
  private applied = 0;
  private next = 0;
  private lastBurst = -Infinity;
  private lastVisual = -Infinity;

  hit(amount: number, maxHealth: number, time: number, seed: string, finishing: boolean): readonly Reward[] | undefined {
    if (amount <= 0) return;
    const plan = this.plan ??= this.makePlan(seed);
    this.applied += amount;
    if (this.next >= plan.length) return;
    if (!finishing && (this.applied < maxHealth * plan[this.next].threshold || time < this.lastBurst + BOSS_COIN_BURST.cooldown)) return;
    // Even a finishing hit that skips multiple health bands pays every remaining planned bonus.
    const end = finishing ? plan.length : this.next + 1;
    const rewards: Reward[] = [];
    for (; this.next < end; this.next++) {
      const visual = Math.max(time, this.lastVisual + BOSS_COIN_BURST.catchupGap);
      this.lastVisual = visual;
      rewards.push({ coins: plan[this.next].coins, delay: visual - time });
    }
    this.lastBurst = time;
    return rewards;
  }

  private makePlan(seed: string): Plan {
    const { minCoins, maxCoins, optionalChance } = BOSS_COIN_BURST;
    const bands = [[.21, .33], [.56, .72], [.84, .91]] as const;
    const count = roll(seed, 73) < optionalChance ? 3 : 2;
    return bands.slice(0, count).map(([from, to], index) => ({
      threshold: from + (to - from) * roll(seed, 11 + index),
      coins: minCoins + Math.floor(roll(seed, 101 + index) * (maxCoins - minCoins + 1)),
    }));
  }
}
