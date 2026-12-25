import type { Art } from './art.ts';
import { GENERAL_SLOTS, HUD_SPRITES } from './catalog.ts';
import type { SlotUnlock } from './combat/player-progression.ts';
import { heroSlotFootprint } from './hero-slot-footprint.ts';
import { clamp } from './layout.ts';
import type { battleLayout, Point, Rect, Viewport } from './layout.ts';

const ATLAS = HUD_SPRITES['slot-unlock-fx'];
const LAND_AT = .39;
const LIFE = .96;
const ease = (p: number) => 1 - (1 - clamp(p, 0, 1)) ** 2;
const target = (event: SlotUnlock) => GENERAL_SLOTS.find(slot => slot.team === 'ally' && slot.number === event.slotNumber);

function stamp(ctx: CanvasRenderingContext2D, image: CanvasImageSource, row: number, p: number,
  x: number, y: number, w: number, h: number, angle: number, alpha: number) {
  if (alpha <= 0 || p < 0) return;
  const { cell, frames } = ATLAS;
  const frame = Math.min(frames - 1, Math.floor(p * frames));
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  if (angle) ctx.rotate(angle);
  ctx.drawImage(image, frame * cell, row * cell, cell, cell, -w / 2, -h / 2, w, h);
  ctx.restore();
}

/** The active glow is on the world ground layer, under heroes, troops and their health bars. */
export function drawSlotUnlockGround(ctx: CanvasRenderingContext2D, art: Art, events: readonly SlotUnlock[], time: number) {
  const image = art.hud?.['slot-unlock-fx'];
  if (!image) return;
  for (const event of events) {
    const age = time - event.at;
    if (age < LAND_AT || age >= LIFE) continue;
    const slot = target(event);
    if (!slot) continue;
    const pad = heroSlotFootprint(slot), { x, y } = pad, land = age - LAND_AT;
    const p = land / .43;
    if (p < 1) {
      const grow = .94 + .105 * ease(p / .65), w = pad.w * grow, h = pad.h * grow;
      const cell = ATLAS.cell, sx = Math.floor(p * ATLAS.frames) * cell, sy = 2 * cell;
      // The two halves come from the same registered VFX Studio ellipse. Only opacity differs.
      const { x: artX, y: artY, w: artW, h: artH } = ATLAS.rim;
      const a = (1 - p) ** .68;
      ctx.save();
      ctx.globalAlpha = a * .77;
      ctx.drawImage(image, sx + artX, sy + artY, artW, artH / 2, x - w / 2, y - h / 2, w, h / 2);
      ctx.globalAlpha = a;
      ctx.drawImage(image, sx + artX, sy + artY + artH / 2, artW, artH / 2, x - w / 2, y, w, h / 2);
      ctx.restore();
    }
    const tail = clamp(land / .51, 0, 1);
    stamp(ctx, image, 3, tail, x, y - 3.75, 87.5 + 13.75 * tail, 41.25, 0, .66 * (1 - tail) ** 1.7);
    [2.8, -2.22, -.55, .76].forEach((arc, i) => {
      const p = (land - i * .038) / .3;
      if (p <= 0 || p >= 1) return;
      const rx = pad.w / 2 * (1 + p * .17), ry = pad.h / 2 * (1 + p * .13);
      stamp(ctx, image, 0, .45 + p * .46, x + Math.cos(arc) * rx, y + Math.sin(arc) * ry - 5 * p,
        16.25 + .94 * i, 13.75, arc, .65 * (1 - p));
    });
  }
}

function route(p: number, from: Point, to: Point): Point {
  const t = clamp(p, 0, 1), s = 1 - t;
  const far = to.x > 360;
  const viaA = { x: far ? from.x + 49 : from.x + (to.x - from.x) * .12 - 29, y: from.y - (far ? 145 : 113) };
  const viaB = { x: to.x - (far ? 61 : 18), y: to.y + (far ? 88 : 66) };
  return {
    x: s ** 3 * from.x + 3 * s * s * t * viaA.x + 3 * s * t * t * viaB.x + t ** 3 * to.x,
    y: s ** 3 * from.y + 3 * s * s * t * viaA.y + 3 * s * t * t * viaB.y + t ** 3 * to.y,
  };
}

/** Feedback originates at the actual HUD face and ends at the exact same world-space pad as the ground effect. */
export function drawSlotUnlockOverlay(ctx: CanvasRenderingContext2D, art: Art, events: readonly SlotUnlock[], time: number,
  layout: ReturnType<typeof battleLayout>, view: Viewport, face: Rect, offset: Point = { x: 0, y: 0 }) {
  const image = art.hud?.['slot-unlock-fx'];
  if (!image) return;
  const s = layout.scale, anchor = { x: face.x + face.w * .85, y: face.y + face.h * .1 };
  const from = layout.toWorld(anchor.x - offset.x, anchor.y - offset.y);
  const toScreen = (x: number, y: number) => {
    const point = layout.toScreen(x, y);
    return { x: point.x + offset.x, y: point.y + offset.y };
  };
  for (const event of events) {
    const age = time - event.at;
    if (age < 0 || age >= LIFE) continue;
    const slot = target(event);
    if (!slot) continue;
    const to = heroSlotFootprint(slot);
    if (age < .245) {
      const p = age / .245, flash = 1 - p ** 1.65;
      stamp(ctx, image, 0, p, anchor.x, anchor.y, (70 + 15 * p) * s, (65 + 12.5 * p) * s, .22, flash);
      if (age >= .045) stamp(ctx, image, 0, (age - .045) / .2, face.x + face.w * .195, anchor.y,
        37.5 * s, 37.5 * s, -.28, (1 - p) * .74);
    }
    if (age >= .07 && age < LAND_AT + .16) {
      const travelTime = LAND_AT - .07;
      for (let k = 4; k >= 1; k--) {
        const past = age - .07 - k * .041;
        if (past < 0 || past > travelTime) continue;
        const q = route(past / travelTime, from, to);
        const p = toScreen(q.x + (k % 2 ? 1 : -1) * k * 1.875, q.y + k * 1.25);
        const size = (10 + k * 2.25) * s;
        stamp(ctx, image, 0, k / 5, p.x, p.y, size, size, .35 * k,
          (5 - k) / 6 * clamp(1 - (age - LAND_AT) * 7, 0, 1));
      }
      if (age < LAND_AT) {
        const p = (age - .07) / travelTime, q = route(p, from, to);
        const before = route(p - .035, from, to), after = route(p + .035, from, to);
        const at = toScreen(q.x, q.y);
        stamp(ctx, image, 1, p, at.x, at.y, (75 - 21.25 * p) * s, (42.5 - 7.5 * p) * s,
          Math.atan2(after.y - before.y, after.x - before.x), .96);
      }
    }
    const land = age - LAND_AT;
    if (land >= .1 && land < .56) {
      const at = toScreen(to.x, to.y - 70 - land * 15);
      const size = 26.25 * s, half = size * 2.6;
      const x = clamp(at.x, (view.insets?.left ?? 0) + half, view.width - (view.insets?.right ?? 0) - half);
      ctx.save();
      ctx.globalAlpha = clamp((land - .1) * 18, 0, 1) * clamp((.56 - land) * 6, 0, 1);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = `bold ${size}px sans-serif`;
      ctx.lineWidth = 5.6 * s; ctx.strokeStyle = '#73420c'; ctx.fillStyle = '#fff3aa';
      ctx.strokeText('坑位已解锁', x, at.y); ctx.fillText('坑位已解锁', x, at.y);
      ctx.restore();
    }
  }
}
