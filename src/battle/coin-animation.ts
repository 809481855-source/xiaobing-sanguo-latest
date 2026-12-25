import { COIN_BOUNCE_END, COIN_FADE_START, COIN_FADE_TIME, COIN_FLIGHT_TIME, COIN_SETTLE_TIME } from './combat/config.ts';
import type { SoldierDeath } from './combat/model.ts';

function coinRandom(death: SoldierDeath, index: number, salt: number) {
  let hash = 2166136261;
  for (const char of `${death.id}:${death.at}:${index}:${salt}`) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return (hash >>> 0) / 4294967296;
}

type Drop = { dx: number; dy: number; size: number; lift: number; spin: number; rollDir: number;
  flightTilt: number; rest: number; squash: number; mirror: number };
const dropsByDeath = new WeakMap<SoldierDeath, { count: number; drops: Drop[] }>();

export function getDrops(death: SoldierDeath) {
  let entry = dropsByDeath.get(death);
  if (!entry) {
    entry = { count: 1 + Math.floor(coinRandom(death, 0, 5) * 5), drops: [] };
    dropsByDeath.set(death, entry);
  }
  return entry;
}

export function getDrop(death: SoldierDeath, index: number): Drop {
  const { count, drops } = getDrops(death);
  if (drops[index]) return drops[index];
  const angle = coinRandom(death, 0, 7) * Math.PI * 2 + (index + (coinRandom(death, index, 8) - .5) * .3) * Math.PI * 2 / count;
  const direction = Math.cos(angle);
  return drops[index] = {
    dx: direction * (75 + coinRandom(death, index, 1) * 15),
    dy: Math.sin(angle) * (26 + coinRandom(death, index, 2) * 12),
    size: 31.2 * (.9 + coinRandom(death, index, 9) * .25),
    lift: 45 + coinRandom(death, index, 3) * 30,
    spin: coinRandom(death, index, 4) * Math.PI * 2,
    rollDir: direction < 0 ? -1 : 1,
    flightTilt: Math.sin(coinRandom(death, index, 6) * Math.PI) * .35,
    rest: coinRandom(death, index, 11) * Math.PI * 2,
    squash: coinRandom(death, index, 12) * .25,
    mirror: coinRandom(death, index, 13) < .5 ? -1 : 1,
  };
}

export type VisibleCoin = { x: number; y: number; size: number; alpha: number };
export type ObserveCoin = (reward: SoldierDeath, coin: VisibleCoin) => void;

export function drawCoin(ctx: CanvasRenderingContext2D, image: CanvasImageSource, death: SoldierDeath, time: number, index: number,
  observe?: ObserveCoin) {
  const age = time - death.at;
  const travel = Math.min(1, age / COIN_FLIGHT_TIME);
  const ease = 1 - (1 - travel) ** 2;
  const drop = getDrop(death, index);
  const groundY = death.y + drop.dy * ease;
  const x = death.x + drop.dx * ease;
  const { size } = drop;
  const rebound = (age - COIN_FLIGHT_TIME) / (COIN_BOUNCE_END - COIN_FLIGHT_TIME);
  const bounce = age < COIN_FLIGHT_TIME ? Math.sin(travel * Math.PI) * drop.lift
    : age < COIN_BOUNCE_END ? Math.abs(Math.sin(rebound * Math.PI * 2)) * 14 * (1 - rebound) : 0;
  const y = groundY - bounce;
  const fade = 1 - Math.max(0, Math.min(1, (age - COIN_FADE_START) / COIN_FADE_TIME));
  ctx.save();
  ctx.globalAlpha = fade * .22 * ease;
  ctx.fillStyle = '#6b4029';
  ctx.beginPath();
  ctx.ellipse(x, groundY + 2, size * .42, size * .15, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.globalAlpha = fade;
  ctx.translate(x, y);
  const roll = 1 - (1 - Math.min(1, age / COIN_BOUNCE_END)) ** 2;
  const spin = drop.spin + drop.rollDir * roll * Math.PI * 2.4;
  const settle = Math.max(0, Math.min(1, (age - COIN_BOUNCE_END) / COIN_SETTLE_TIME));
  const flat = 1 - (1 - settle) ** 2;
  const face = Math.max(.15, Math.abs(Math.cos(spin))) * (1 - flat) + flat;
  ctx.rotate(drop.flightTilt * (1 - flat) + drop.rest * flat);
  ctx.scale(Math.max(.15, face) * drop.mirror, 1 - drop.squash * flat);
  ctx.drawImage(image, -size / 2, -size / 2, size, size);
  ctx.restore();
  if (observe && (death.coins ?? 0) > 0) observe(death, { x, y, size, alpha: fade });
}

