import type { Art } from './art.ts';
import { drawCoin } from './coin-animation.ts';
import type { ObserveCoin } from './coin-animation.ts';
import { DESIGN } from './catalog.ts';
import { drawBossCoinReward, drawBossCoinShower } from './boss-coin-shower.ts';
import { BOSS_COIN_SHOWER_TIME, bossCoinVisualAt, coinDropActive } from './combat/presentation.ts';
import type { BossHitCoinDrop, FieldState } from './combat/presentation.ts';

const HIT_COIN_VISUAL_TIME = .85, MAX_HIT_AWARDS = 8, MAX_SHOWERS = 2, HIT_SCALE = .65;
const displayDrops = new WeakMap<BossHitCoinDrop, BossHitCoinDrop>();

// Boss-hit coins start outside the actor, not in the crowded impact/health-bar area.
function displayDrop(drop: BossHitCoinDrop): BossHitCoinDrop {
  let shown = displayDrops.get(drop);
  if (shown) return shown;
  let hash = 2166136261;
  for (const ch of drop.id) hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619);
  const side = hash & 1 ? 1 : -1;
  shown = { ...drop, x: Math.max(24, Math.min(DESIGN.width - 24, drop.x + side * (150 + ((hash >>> 1) % 70)))),
    y: Math.max(24, Math.min(DESIGN.height - 24, drop.y + ((hash >>> 8) % 121) - 60)) };
  displayDrops.set(drop, shown);
  return shown;
}

/** Budget visual clutter only: every reward is still recorded and credited in full. */
export function collectBossCoinDraws(ctx: CanvasRenderingContext2D, art: Art, state: FieldState, time: number, observe?: ObserveCoin) {
  const actors: { y: number; draw: () => void }[] = [];
  const image = art['coin-drop'];
  const drops = state.combat.bossHitCoins ?? [];
  const normal = drops.filter(drop => !drop.burst && coinDropActive(state, drop) && time - drop.at < HIT_COIN_VISUAL_TIME).slice(-MAX_HIT_AWARDS);
  const showers = drops.filter(drop => drop.burst && time >= bossCoinVisualAt(drop) && time < bossCoinVisualAt(drop) + BOSS_COIN_SHOWER_TIME).slice(-MAX_SHOWERS);
  // Always behind combatants and health bars, including the Boss.
  for (const drop of normal) {
    if (!image) continue;
    const shown = displayDrop(drop);
    for (let index = 0; index < drop.coins; index++) actors.push({ y: -10000, draw: () => {
      ctx.save(); ctx.translate(shown.x, shown.y); ctx.scale(HIT_SCALE, HIT_SCALE); ctx.translate(-shown.x, -shown.y);
      drawCoin(ctx, image, shown, time, index, observe && ((_shown, coin) => observe(drop, {
        ...coin, x: shown.x + (coin.x - shown.x) * HIT_SCALE, y: shown.y + (coin.y - shown.y) * HIT_SCALE,
        size: coin.size * HIT_SCALE,
      }))); ctx.restore();
    } });
  }
  for (const drop of showers) {
    const age = time - bossCoinVisualAt(drop);
    actors.push({ y: -10000, draw: () => {
      if (image) drawBossCoinShower(ctx, image, drop, age);
      drawBossCoinReward(ctx, drop, age);
    } });
  }
  return actors;
}
