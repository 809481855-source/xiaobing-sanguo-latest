/** Independent, deterministic cosmetic-reward rolls: do not consume combat or recruitment RNG. */
function roll(key: string, salt: number) {
  let h = 2166136261 ^ salt;
  for (const char of key) h = Math.imul(h ^ char.charCodeAt(0), 16777619);
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return ((h ^ (h >>> 16)) >>> 0) / 2 ** 32;
}

export const BOSS_HIT_COINS = { min: 1, max: 2, burstChance: .03, burstMin: 10, burstMax: 15 } as const;

/** Every applied hit pays normally and independently rolls for an additional burst. */
export function bossHitCoinReward(key: string): { coins: number; burst: number } {
  const coins = BOSS_HIT_COINS.min + Math.floor(roll(key, 101) * (BOSS_HIT_COINS.max - BOSS_HIT_COINS.min + 1));
  const burst = roll(key, 73) < BOSS_HIT_COINS.burstChance
    ? BOSS_HIT_COINS.burstMin + Math.floor(roll(key, 211) * (BOSS_HIT_COINS.burstMax - BOSS_HIT_COINS.burstMin + 1)) : 0;
  return { coins, burst };
}
