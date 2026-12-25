import type { Art } from './art.ts';
import { drawCoin, getDrop } from './coin-animation.ts';
import type { ObserveCoin } from './coin-animation.ts';
import { drawBossCoinReward, drawBossCoinShower } from './boss-coin-shower.ts';
import { BOSS_COIN_SHOWER_TIME, bossCoinVisualAt, coinDropActive } from './combat/presentation.ts';
import type { FieldState } from './combat/presentation.ts';

/** Boss-hit visuals consume recorded events without changing combat or wallet state. */
export function collectBossCoinDraws(ctx: CanvasRenderingContext2D, art: Art, state: FieldState, time: number, observe?: ObserveCoin) {
  const actors: { y: number; draw: () => void }[] = [];
  const image = art['coin-drop'];
  for (const drop of state.combat.bossHitCoins ?? []) {
    if (drop.burst) {
      const age = time - bossCoinVisualAt(drop);
      if (age < 0 || age >= BOSS_COIN_SHOWER_TIME) continue;
      // One depth actor for a whole shower, not an extra world-actor sort per coin.
      actors.push({ y: drop.y + 2, draw: () => {
        if (image) drawBossCoinShower(ctx, image, drop, age);
        drawBossCoinReward(ctx, drop, age);
      } });
      continue;
    }
    if (!image || !coinDropActive(state, drop)) continue;
    for (let index = 0; index < drop.coins; index++) {
      const y = drop.y + getDrop(drop, index).dy;
      actors.push({ y, draw: () => drawCoin(ctx, image, drop, time, index, observe) });
    }
  }
  return actors;
}
