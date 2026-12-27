import bank from '../../assets/story/scientist-rift.json' with { type: 'json' };
import type { Art } from './art.ts';
import { SPRITES } from './catalog.ts';
import { newRecruitFrame, recruitVisualScale } from './new-recruits.ts';
import { drawAtlasCell } from './trimmed-atlas.ts';
import { TROOP_ATTACK_CELL, TROOP_LEGACY_BODY, TROOP_RENDER_SCALE, troopBattleFrame } from './troop-attack-atlas.ts';
import { troopPose } from './troop-animation.ts';
import { SCIENTIST_RIFT, riftWidthFit } from './combat/scientist-rift.ts';
import type { RiftIntake, ScientistRiftVisual } from './combat/scientist-rift.ts';
import type { Impact, Pos } from './combat/model.ts';
import { drawProjectile } from './attack-fx.ts';

export type ScientistRiftArt = { cast: CanvasImageSource; loop: CanvasImageSource };
export const SCIENTIST_RIFT_ATLAS = bank;
const R = SCIENTIST_RIFT;
const clamp = (n: number) => Math.max(0, Math.min(1, n));
const ease = (a: number, b: number, v: number) => { const p = clamp((v - a) / (b - a)); return p * p * (3 - 2 * p); };
const mix = (a: number, b: number, p: number) => a + (b - a) * p;
const line = (a: Pos, b: Pos, t: number): Pos => ({ x: mix(a.x, b.x, t), y: mix(a.y, b.y, t) });

function cell(ctx: CanvasRenderingContext2D, art: CanvasImageSource, index: number, meta: typeof bank.cast,
  x: number, y: number, w: number, h: number) {
  ctx.drawImage(art, index % meta.columns * meta.width, Math.floor(index / meta.columns) * meta.height, meta.width, meta.height, x, y, w, h);
}

function stamp(ctx: CanvasRenderingContext2D, art: ScientistRiftArt, i: number, p: Pos, w: number, h: number, alpha = 1, angle = 0) {
  if (alpha < .015) return;
  ctx.save(); ctx.globalAlpha *= alpha;
  if (angle) {
    ctx.translate(p.x, p.y); ctx.rotate(angle);
    cell(ctx, art.cast, i, bank.cast, -w * .5, -h * .5, w, h);
  } else cell(ctx, art.cast, i, bank.cast, p.x - w * .5, p.y - h * .5, w, h);
  ctx.restore();
}

function flow(ctx: CanvasRenderingContext2D, art: ScientistRiftArt, i: number, a: Pos, b: Pos, alpha: number, maxWidth = 365) {
  const d = Math.hypot(b.x - a.x, b.y - a.y);
  if (d < 5) return;
  const normal = Math.min(maxWidth, d * 1.95);
  stamp(ctx, art, i, line(a, b, .48), normal, 34 + normal * .047, alpha, Math.atan2(b.y - a.y, b.x - a.x));
}

function body(ctx: CanvasRenderingContext2D, art: ScientistRiftArt, p: Pos, w: number, h: number, age: number) {
  const [x0, y0, x1, y1] = bank.loop.crop;
  const [sx, sy] = bank.loop.sourceSize;
  const index = Math.max(0, Math.floor(age * bank.loop.fps + 1e-6)) % bank.loop.frames;
  // Identical trim, scale, origin and Alpha mask for all 60 frames. Only the RGB light animation advances.
  cell(ctx, art.loop, index, bank.loop, p.x + w * (x0 / sx - .5), p.y + h * (y0 / sy - .5), w * (x1 - x0) / sx, h * (y1 - y0) / sy);
}

function troop(ctx: CanvasRenderingContext2D, art: Art, unit: NonNullable<RiftIntake['unit']>, time: number, p: Pos, scale: number, opacity: number) {
  const recruit = newRecruitFrame(art, unit, time);
  const f = recruit ?? troopBattleFrame(art, unit, time);
  const bodyScale = (unit.team === 'enemy' && unit.elite ? 1.12 : 1) * scale;
  ctx.save(); ctx.globalAlpha *= opacity;
  if (f) {
    const a = recruit?.cell ?? TROOP_ATTACK_CELL;
    const s = TROOP_RENDER_SCALE * bodyScale * (recruit ? recruitVisualScale(recruit.kind, unit.storyZombie, unit.storyBrawlerMinion, unit.storyDemonMinion) : 1);
    drawAtlasCell(ctx, f.image, f.sourceX, f.sourceY, a.w, a.h, p.x - a.footX * s, p.y - (a.footY - 17) * s, a.w * s, a.h * s, false);
  } else {
    const key = `${unit.team}-${unit.troop}` as const;
    const atlas = art.troopMotion?.[key], image = atlas ?? art[key];
    const { w, h } = SPRITES[key], footY = TROOP_LEGACY_BODY[unit.troop].footY;
    if (image) {
      const frame = troopPose(unit, time, time).frame;
      if (atlas) ctx.drawImage(atlas, frame * w, 0, w, h, p.x - w * bodyScale / 2, p.y - (footY - 17) * bodyScale, w * bodyScale, h * bodyScale);
      else ctx.drawImage(image, p.x - w * bodyScale / 2, p.y - (footY - 17) * bodyScale, w * bodyScale, h * bodyScale);
    }
  }
  ctx.restore();
}

function intake(ctx: CanvasRenderingContext2D, images: Art, art: ScientistRiftArt, item: RiftIntake, time: number, detailed: boolean) {
  const t = clamp((time - item.at) / Math.max(1e-6, item.endAt - item.at));
  if (t >= 1) return;
  const motion = t ** 1.58;
  const p = line(item.from, item.to, motion);
  p.x += Math.sign(item.from.x - item.to.x) * 11 * Math.sin(Math.PI * motion);
  const opacity = 1 - ease(.79, 1, t), scale = 1 - .76 * ease(.24, 1, t);
  if (detailed || !item.unit) flow(ctx, art, 5 + Math.floor(time * 12) % 3, p, item.to, .83 * opacity * ease(0, .22, t));
  if (item.unit) troop(ctx, images, item.unit, item.at, p, scale, opacity);
  else if (item.shot) {
    ctx.save(); ctx.translate(p.x, p.y); ctx.scale(scale, scale); ctx.translate(-p.x, -p.y);
    drawProjectile(ctx, { ...item.shot, ...p, heroCast: undefined }, opacity, undefined, true, images.heroSkills);
    ctx.restore();
  } else stamp(ctx, art, 9, p, 29 * scale, 36 * scale, .66 * opacity);
}

export function drawScientistRift(ctx: CanvasRenderingContext2D, images: Art, fx: ScientistRiftVisual, time: number, compact: boolean) {
  const art = images.scientistRift;
  if (!art) return;
  if (fx.cast) {
    const cast = fx.cast, t = time - cast.at;
    const reach = ease(.115, .31, t), seed = line(cast.orb, cast.center, reach);
    seed.x -= 13 * Math.sin(Math.PI * reach);
    const pulse = ease(.025, .126, t) * (1 - ease(.25, .47, t));
    stamp(ctx, art, 9, cast.orb, 36 + 10 * pulse, 31 + 9 * pulse, .77 * pulse);
    flow(ctx, art, 7, cast.orb, seed, ease(.115, .21, t) * (1 - ease(.35, .52, t)), 270);
    if (t < .316) stamp(ctx, art, 9, seed, 17 + 10 * reach, 18 + 11 * reach, .81 * ease(.115, .18, t));
    if (t >= .295) {
      const p = ease(.295, R.windup, t), w = mix(51, R.width, p) * riftWidthFit(cast.center.x);
      const h = w * .5 * mix(.77, 1, p);
      if (p >= .81) body(ctx, art, cast.center, w, h, 0);
      else stamp(ctx, art, p < .35 ? 0 : 1, cast.center, w, h);
    }
  }
  if (fx.active) {
    const window = fx.active;
    for (const [i, captured] of fx.intakes.entries()) intake(ctx, images, art, captured, time, !compact || i % 2 === 0);
    const age = time - window.openAt, close = ease(R.duration - R.close, R.duration, age);
    const w = R.width * riftWidthFit(window.center.x) * (1 - .02 * close);
    body(ctx, art, window.center, w, w * .5 * (1 - .74 * close), age);
  }
  if (fx.burst) {
    const { center, at } = fx.burst, age = time - at;
    const times = [0, .073, .16, .26, .40, .52, .73, R.burstTime];
    const widths = [375, 483, 518, 525, 529, 532, 535, 535];
    const heights = [259, 285, 295, 300, 318, 326, 333, 338];
    const opacities = [1, 1, 1, .98, .84, .49, .45, 0];
    const fit = riftWidthFit(center.x);
    for (let i = 0; i < 7; i++) if (age >= times[i] && age < times[i + 1]) {
      const p = ease(times[i], times[i + 1], age);
      const w = mix(widths[i], widths[i + 1], p) * fit, h = mix(heights[i], heights[i + 1], p) * fit;
      const a = mix(opacities[i], opacities[i + 1], p);
      stamp(ctx, art, 8 + i, center, w, h, a * (i === 6 ? 1 : 1 - p));
      if (i < 6) stamp(ctx, art, 9 + i, center, w, h, a * p);
      break;
    }
    if (age > .105 && age < .72) {
      const q = ease(.105, .72, age), a = .65 * ease(.105, .22, age) * (1 - ease(.34, .72, age));
      stamp(ctx, art, 3, center, 482 * fit, 241 * fit, a * (1 - q));
      stamp(ctx, art, 4, center, 482 * fit, 241 * fit, a * q);
    }
  }
}

export function drawScientistRiftHit(ctx: CanvasRenderingContext2D, art: ScientistRiftArt | undefined, hit: Impact, time: number) {
  if (!art) return;
  const a = time - hit.at;
  if (a >= 0 && a < .31) stamp(ctx, art, a < .12 ? 9 : 11, hit, 62 + 48 * a, 58 + 43 * a, .87 * (1 - ease(.053, .31, a)));
}

