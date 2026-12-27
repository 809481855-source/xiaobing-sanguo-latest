import { DESIGN } from './catalog.ts';
import type { BossHitCoinDrop } from './combat/presentation.ts';
import { BOSS_COIN_SHOWER_TIME, bossCoinVisualAt } from './combat/presentation.ts';
import type { GoldHitStamp } from './hit-stamp.ts';

const POP_TIME = .33;
const PATHS = new WeakMap<BossHitCoinDrop, readonly CoinArc[]>();
type CoinArc = Readonly<{ x: number; y: number; delay: number; flight: number; rise: number; size: number; spin: number; roll: number }>;

/** The authored sprite's real alpha is reused by the hit stamp, so only the Boss itself flashes. */
export function bossCoinGoldFlash(drops: readonly BossHitCoinDrop[] | undefined, id: string | undefined, time: number): GoldHitStamp | undefined {
  if (!drops || !id) return;
  for (let i = drops.length - 1; i >= 0; --i) {
    const drop = drops[i];
    if (drop.burst?.bossId !== id) continue;
    const age = time - bossCoinVisualAt(drop);
    if (age >= 0 && age < POP_TIME) return { tone: 'gold', opacity: .36 * (1 - age / POP_TIME) ** 1.2 };
  }
}

function showerPaths(drop: BossHitCoinDrop) {
  let paths = PATHS.get(drop);
  if (paths) return paths;
  let seed = 2166136261;
  for (const char of `${drop.id}:${drop.at}`) seed = Math.imul(seed ^ char.charCodeAt(0), 16777619);
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  const rotation = random() * Math.PI * 2;
  paths = Array.from({ length: drop.coins }, (_, i) => {
    const angle = rotation + i * 2.39996323 + random() * .28;
    const radius = 165 + 125 * Math.sqrt((i + .5) / drop.coins) + random() * 18;
    return { x: Math.max(19, Math.min(DESIGN.width - 19, drop.x + Math.cos(angle) * radius)),
      y: Math.min(DESIGN.height - 20, drop.y + Math.sin(angle) * radius * .48 + 13),
      delay: .035 + random() * .17, flight: .58 + random() * .29, rise: 46 + random() * 78,
      size: 12 + random() * 7, spin: random() * Math.PI * 2, roll: (i % 2 ? -1 : 1) * (1.5 + random() * 2) };
  }).sort((a, b) => a.y - b.y);
  PATHS.set(drop, paths);
  return paths;
}

export function drawBossCoinShower(ctx: CanvasRenderingContext2D, image: CanvasImageSource, drop: BossHitCoinDrop, age: number) {
  if (!drop.burst || age < 0 || age >= BOSS_COIN_SHOWER_TIME) return;
  const alpha = Math.min(1, (BOSS_COIN_SHOWER_TIME - age) / .38);
  const startHeight = 62 + drop.burst.lift;
  for (const coin of showerPaths(drop)) {
    const local = age - coin.delay;
    if (local < 0) continue;
    const p = Math.min(1, local / coin.flight), travel = 1 - (1 - p) ** 2;
    const x = drop.x + (coin.x - drop.x) * (.55 + .45 * travel);
    const groundY = drop.y + (coin.y - drop.y) * (.55 + .45 * travel);
    const settle = Math.min(1, Math.max(0, (local - coin.flight) / .34));
    const height = startHeight * (1 - p) + 4 * coin.rise * p * (1 - p)
      + 12 * Math.abs(Math.sin(settle * 2 * Math.PI)) * (1 - settle);
    const face = Math.max(.18, Math.abs(Math.cos(coin.spin + coin.roll * p * 2 * Math.PI)));
    ctx.save();
    ctx.globalAlpha *= alpha * Math.min(1, .55 + local * 12);
    ctx.translate(x, groundY - height);
    ctx.rotate(.40 * Math.sin(coin.spin + coin.roll * p * Math.PI) + (coin.spin - Math.PI) * settle);
    ctx.scale(face + (1 - face) * settle, 1 - .19 * settle);
    ctx.drawImage(image, -coin.size / 2, -coin.size / 2, coin.size, coin.size);
    ctx.restore();
  }
}

export function drawBossCoinReward(ctx: CanvasRenderingContext2D, drop: BossHitCoinDrop, age: number) {
  if (!drop.burst || age < .125 || age >= 1.46) return;
  const x = Math.max(73, Math.min(DESIGN.width - 73, drop.x + (drop.x < DESIGN.width * .56 ? 220 : -220)));
  const rise = 1 - (1 - Math.min(1, age / .58)) ** 2;
  const y = drop.y - drop.burst.lift - 84 - 30 * rise;
  ctx.save();
  ctx.globalAlpha *= Math.min(1, (age - .125) * 12, (1.46 - age) / .30);
  ctx.translate(x, y);
  const scale = 1 + .24 * Math.sin(Math.PI * Math.min(1, (age - .125) / .31));
  ctx.scale(scale, scale);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#41230b';
  ctx.lineWidth = 4;
  ctx.font = 'bold 15px sans-serif';
  ctx.fillStyle = '#fff4c4';
  ctx.strokeText('暴金币', 0, -25);
  ctx.fillText('暴金币', 0, -25);
  ctx.font = 'bold 25px sans-serif';
  ctx.fillStyle = '#ffda58';
  ctx.lineWidth = 6;
  ctx.strokeText(`+${drop.coins}`, 0, 0);
  ctx.fillText(`+${drop.coins}`, 0, 0);
  ctx.restore();
}
