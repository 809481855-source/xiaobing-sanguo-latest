import type { Art } from './art.ts';
import { HUD_SPRITES } from './catalog.ts';
import type { Soldier } from './combat/model.ts';
import { heroSlotFootprint } from './hero-slot-footprint.ts';
import { clamp } from './layout.ts';
import type { Point } from './layout.ts';

const JADE = HUD_SPRITES['hero-summon-fx'];
const GOLD = HUD_SPRITES['hero-upgrade-fx'];
export const HERO_SUMMON_FX_TIME = JADE.frames * JADE.frameMs / 1000;
const HERO_UPGRADE_FX_TIME = .71;
export const HERO_UPGRADE_GROUND_TIME = .157;
export type HeroSlotSweepTone = 'summon' | 'upgrade';
const imageFor = (art: Art, tone: HeroSlotSweepTone) =>
  art.hud?.[tone === 'upgrade' ? 'hero-upgrade-fx' : 'hero-summon-fx'];

/** A successful upgrade takes over the same slot, even if the original summon is still fading. */
export function heroSlotSweepAt(unit: Pick<Soldier, 'heroSummonedAt' | 'heroUpgradedAt' | 'enteredAt'>, time: number, art: Art) {
  const { heroSummonedAt: summoned, heroUpgradedAt: upgraded, enteredAt } = unit;
  const upgrade = upgraded !== undefined && upgraded >= (summoned ?? -Infinity);
  const tone: HeroSlotSweepTone = upgrade ? 'upgrade' : 'summon';
  const at = upgrade ? upgraded : summoned === enteredAt ? summoned : undefined;
  if (at === undefined || !imageFor(art, tone)) return;
  const age = time - at;
  return age >= 0 && age < (upgrade ? HERO_UPGRADE_FX_TIME : HERO_SUMMON_FX_TIME) ? { age, tone } : undefined;
}

export const heroSummonAlpha = (age: number) => .69 + .31 * (1 - (1 - clamp(age / .10, 0, 1)) ** 2);

/** One transparent sprite overlays the portrait, so the original ribbon can pass in front. */
export function drawHeroSummon(ctx: CanvasRenderingContext2D, art: Art, slot: Point, age: number) {
  const image = imageFor(art, 'summon');
  if (!image || age < 0 || age >= HERO_SUMMON_FX_TIME) return;
  const { cellW, cellH, columns, frameMs, frames, pivotX, pivotY, groundW, groundH } = JADE;
  const f = Math.min(frames - 1, Math.floor(age * 1000 / frameMs));
  const row = Math.floor(f / columns);
  const pad = heroSlotFootprint(slot);
  const sx = pad.w / groundW, sy = pad.h / groundH;
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.drawImage(image, (f % columns) * cellW, row * cellH, cellW, cellH,
    pad.x - pivotX * sx, pad.y - pivotY * sy, cellW * sx, cellH * sy);
  ctx.restore();
}

function rim(ctx: CanvasRenderingContext2D, image: CanvasImageSource, pad: ReturnType<typeof heroSlotFootprint>,
  strip: number, progress: number, scale: number, opacity: number, front: boolean) {
  const { cell, frames, rim: crop } = GOLD;
  const f = Math.min(frames - 1, Math.floor(clamp(progress, 0, 1) * frames));
  const offset = front ? crop.h * .5 : 0;
  const w = pad.w * scale, h = pad.h * scale;
  ctx.save();
  ctx.globalAlpha = opacity * (front ? 1 : .70);
  ctx.drawImage(image, f * cell + crop.x, strip * cell + crop.y + offset, crop.w, crop.h * .5,
    pad.x - w * .5, pad.y - (front ? 0 : h * .5), w, h * .5);
  ctx.restore();
}

/** Both halves share the real pad's center/axes. Only their drawing order and brightness differ. */
export function drawHeroUpgradeGround(ctx: CanvasRenderingContext2D, art: Art, slot: Point, age: number, layer: 'back' | 'front') {
  const image = imageFor(art, 'upgrade');
  if (!image || age < 0 || age >= HERO_UPGRADE_FX_TIME) return;
  const pad = heroSlotFootprint(slot), front = layer === 'front';
  if (age < HERO_UPGRADE_GROUND_TIME) {
    const p = age / HERO_UPGRADE_GROUND_TIME;
    rim(ctx, image, pad, 0, p, .93 + .06 * p, (.59 + .41 * p) * (1 - p ** 4), front);
  }
  if (front && age >= .32) {
    const { cell, frames } = GOLD;
    const p = (age - .32) / (HERO_UPGRADE_FX_TIME - .32);
    const f = Math.min(frames - 1, Math.floor(p * frames));
    ctx.save();
    // The Studio flecks preserve the empty space above the back rim; they remain low at the boots.
    ctx.globalAlpha = (1 - p) ** .85 * .77;
    ctx.drawImage(image, f * cell, GOLD.flecks * cell, cell, cell, pad.x - 51, pad.y - 29, 102, 63);
    ctx.restore();
  }
}

/** One circular sweep translates up the vertical axis while keeping the pad's projected ellipse. */
export function drawHeroUpgradeSweep(ctx: CanvasRenderingContext2D, art: Art, slot: Point, age: number, layer: 'back' | 'front') {
  const image = imageFor(art, 'upgrade');
  const start = .106, end = .52;
  if (!image || age < start || age >= end) return;
  const p = (age - start) / (end - start), pad = heroSlotFootprint(slot);
  const lift = 61 * (1 - (1 - p) ** 1.46);
  const opacity = (.79 + .21 * clamp(p * 7, 0, 1)) * (1 - p ** 2.2) ** .76;
  rim(ctx, image, { ...pad, y: pad.y - lift }, 1, p, .98 + .045 * Math.sin(p * Math.PI), opacity, layer === 'front');
}
