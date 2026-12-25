import type { Art } from './art.ts';
import { drawCoin, getDrop, getDrops } from './coin-animation.ts';
import type { ObserveCoin } from './coin-animation.ts';
import { collectBossCoinDraws } from './boss-coin-fx.ts';
import type { SoldierDeath } from './combat/model.ts';
import { coinDropActive } from './combat/presentation.ts';
import type { FieldState } from './combat/presentation.ts';

const crowdedDeaths = new WeakMap<SoldierDeath, boolean>();

function drawSoldierDeath(ctx: CanvasRenderingContext2D, art: Art, death: SoldierDeath, time: number, index: number, observe?: ObserveCoin) {
  const age = time - death.at;
  const burst = Math.max(0, 1 - age / .35);
  if (burst && index === 0) {
    ctx.save();
    ctx.globalAlpha = burst;
    ctx.fillStyle = '#ffe9a4';
    ctx.beginPath(); ctx.arc(death.x, death.y - 25, 8 + (1 - burst) * 25, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#e7914c';
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(death.x, death.y - 25, 14 + (1 - burst) * 32, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  }
  const image = art['coin-drop'];
  if (image) drawCoin(ctx, image, death, time, index, observe);
}

/** Coin shape and scatter are fixed per death; only motion and opacity are evaluated per frame. */
export function collectCoinDraws(ctx: CanvasRenderingContext2D, art: Art, state: FieldState, time: number, observe?: ObserveCoin) {
  const actors: { y: number; draw: () => void }[] = [];
  const { compactEffects, combat: { deaths, progression } } = state;
  for (const death of deaths) {
    if (!coinDropActive(state, death)) continue;
    const original = progression ? (death.coins ?? 0) : compactEffects ? 1 : getDrops(death).count;
    // In a local burst, keep one visible coin per death without changing awarded gold.
    // Determine density from earlier death events so the count stays stable over its lifetime.
    let crowded = crowdedDeaths.get(death);
    if (crowded === undefined) {
      crowded = !!progression && deaths.some(other => other !== death && (other.coins ?? 0) > 0 &&
        (other.at < death.at || (other.at === death.at && other.id < death.id)) && death.at - other.at <= .7 &&
        Math.hypot(death.x - other.x, death.y - other.y) < 105);
      crowdedDeaths.set(death, crowded);
    }
    const count = crowded ? Math.min(original, 1) : original;
    for (let index = 0; index < count; index++) {
      const y = death.y + getDrop(death, index).dy;
      actors.push({ y, draw: () => drawSoldierDeath(ctx, art, death, time, index, observe) });
    }
  }
  actors.push(...collectBossCoinDraws(ctx, art, state, time, observe));
  return actors;
}
