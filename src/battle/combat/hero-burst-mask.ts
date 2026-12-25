import masks from '../../../assets/battle/vfx/hero-burst-hit-masks.json' with { type: 'json' };
import type { HeroAttackStyle } from './attack-style.ts';

const GRID = masks.grid;
const data = Object.fromEntries(Object.entries(masks.styles).map(([style, entry]) =>
  [style, { ...entry, bytes: Uint8Array.from(entry.bits.match(/../g)!.map(byte => parseInt(byte, 16))) }])) as Record<string,
    { bytes: Uint8Array; widthFactor: number; heightFactor: number }>;

/** Uses conservative opaque cells from the first painted burst frame. */
export function touchesHeroBurstArt(style: HeroAttackStyle, dx: number, dy: number, targetRadius: number, visualRadius: number, visualRadiusX = visualRadius) {
  const mask = data[style];
  if (!mask) return undefined;
  const width = visualRadiusX * mask.widthFactor, height = visualRadius * mask.heightFactor;
  const cellX = width / GRID, cellY = height / GRID;
  const x = dx + width / 2, y = dy + height / 2;
  if (x + targetRadius < 0 || y + targetRadius < 0 || x - targetRadius > width || y - targetRadius > height) return false;
  const left = Math.max(0, Math.floor((x - targetRadius) / cellX));
  const right = Math.min(GRID - 1, Math.floor((x + targetRadius) / cellX));
  const top = Math.max(0, Math.floor((y - targetRadius) / cellY));
  const bottom = Math.min(GRID - 1, Math.floor((y + targetRadius) / cellY));
  for (let row = top; row <= bottom; row++) for (let col = left; col <= right; col++) {
    const n = row * GRID + col;
    if (!(mask.bytes[n >> 3] & (1 << (n & 7)))) continue;
    const nearestX = Math.max(col * cellX, Math.min(x, (col + 1) * cellX));
    const nearestY = Math.max(row * cellY, Math.min(y, (row + 1) * cellY));
    if ((nearestX - x) ** 2 + (nearestY - y) ** 2 <= targetRadius ** 2) return true;
  }
  return false;
}
