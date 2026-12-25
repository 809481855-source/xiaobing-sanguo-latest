import { BRAWLER_FIST_FLIGHT } from './combat/brawler-fist.ts';
import type { BrawlerLanding } from '../story/brawler-entrance.ts';
import { DESIGN } from './catalog.ts';
import { BRAWLER_SLAM } from '../story/brawler-slam.ts';
import type { BrawlerSlamCast } from '../story/brawler-slam.ts';
import type { Direction, Pos } from './combat/model.ts';

type Sheet = { w: number; h: number; columns: number; ax: number; ay: number };
const LANDING_CELL = { w: 168, h: 88, columns: 5, ax: 84, ay: 44 } as const;
const LANDING_FRAMES = 15, LANDING_FPS = 15, LANDING_FADE_START = .8;
const LANDING_SCALE_X = 276 * 1.42 / LANDING_CELL.w, LANDING_SCALE_Y = 144 * 1.42 / LANDING_CELL.h;
const LANDING_CORE_HALF = 16, LANDING_SAFE_INSET = 4;
const PUNCH_CELL = { w: 168, h: 112, columns: 4, ax: 131, ay: 56 } as const;
const CONTACT_CELL = { ...PUNCH_CELL, ax: 74 };
export const BRAWLER_FIRE_TIME = .26;
const CONTACT_TIME = .17;
// Establish the fists and bright contact first; the remaining cels are follow-through and embers.
const PUNCH_FRAME_AT = [0, .016, .032, .048, .080, .115, .153, .197] as const;
function drawCell(ctx: CanvasRenderingContext2D, image: CanvasImageSource, sheet: Sheet, index: number, sx: number, sy: number) {
  const { w, h, columns, ax, ay } = sheet;
  ctx.drawImage(image, index % columns * w, Math.floor(index / columns) * h, w, h, -ax * sx, -ay * sy, w * sx, h * sy);
}

/** Combat telegraph only; the actual ground impact uses the authored entrance sheet. */
export function drawBrawlerWarning(ctx: CanvasRenderingContext2D, cast: BrawlerSlamCast, t: number) {
  if (cast.landedAt !== undefined || t < cast.at || t + 1e-8 >= cast.hitsAt) return;
  const { radius, aspectY } = BRAWLER_SLAM;
  const progress = Math.min(1, (t - cast.at) / (cast.hitsAt - cast.at));
  ctx.save();
  ctx.beginPath(); ctx.ellipse(cast.x, cast.y, radius, radius * aspectY, 0, 0, Math.PI * 2);
  ctx.globalAlpha *= .32 + progress * .25;
  ctx.fillStyle = '#ac421b'; ctx.fill();
  ctx.strokeStyle = '#ffcb73'; ctx.lineWidth = 3; ctx.stroke();
  ctx.restore();
}

/** The ground crack is registered to the planted feet, never to the airborne sprite. */
export function drawBrawlerLanding(ctx: CanvasRenderingContext2D, image: CanvasImageSource, landing: BrawlerLanding, t: number) {
  const age = t - landing.at, end = LANDING_FRAMES / LANDING_FPS;
  if (age < -1e-8 || age + 1e-8 >= end) return;
  const frame = Math.min(LANDING_FRAMES - 1, Math.max(0, Math.floor(age * LANDING_FPS + 1e-8)));
  ctx.save(); ctx.translate(landing.x, landing.y + 1);
  if (age > LANDING_FADE_START) ctx.globalAlpha *= (end - age) / (end - LANDING_FADE_START);
  const { w, h, columns, ax, ay } = LANDING_CELL;
  const half = ax * LANDING_SCALE_X;
  const left = Math.min(half, landing.x - LANDING_SAFE_INSET);
  const right = Math.min(half, DESIGN.width - landing.x - LANDING_SAFE_INSET);
  if (left === half && right === half) {
    // Center field stays pixel-identical and uses the original single blit.
    drawCell(ctx, image, LANDING_CELL, frame, LANDING_SCALE_X, LANDING_SCALE_Y);
  } else {
    // Inset only the threatened wing. Preserve all source columns, the gold core,
    // the opposite wing and vertical perspective. Never clip or shift the foot pivot.
    const srcX = frame % columns * w, srcY = Math.floor(frame / columns) * h;
    const y = -ay * LANDING_SCALE_Y, drawH = h * LANDING_SCALE_Y;
    const core = LANDING_CORE_HALF * LANDING_SCALE_X, wing = ax - LANDING_CORE_HALF;
    const cutL = left < half ? wing : 0, cutR = right < half ? wing : 0;
    ctx.drawImage(image, srcX + cutL, srcY, w - cutL - cutR, h,
      -half + cutL * LANDING_SCALE_X, y, (w - cutL - cutR) * LANDING_SCALE_X, drawH);
    if (cutL) ctx.drawImage(image, srcX, srcY, cutL, h, -left, y, left - core, drawH);
    if (cutR) ctx.drawImage(image, srcX + w - cutR, srcY, cutR, h, core, y, right - core, drawH);
  }
  ctx.restore();
}

export function brawlerFistDirection(origin: Pos, contact: Pos | undefined, fallback: Direction): Direction {
  if (!contact) return fallback;
  const dirX = contact.x - origin.x, dirY = contact.y - origin.y;
  const length = Math.hypot(dirX, dirY);
  return length < 1 || dirX * fallback.dirX + dirY * fallback.dirY < 0 ? fallback : { dirX: dirX / length, dirY: dirY / length };
}

/** Fast, short visual follow-through for the existing melee strike, not a second projectile hit. */
export function drawBrawlerPunchFx(ctx: CanvasRenderingContext2D, image: CanvasImageSource, point: Pos,
  aim: Direction, age: number, kind: 'fist' | 'hit', boss = false, contact?: Pos, position?: Pos) {
  const life = kind === 'fist' ? BRAWLER_FIRE_TIME : CONTACT_TIME;
  if (age < -1e-8 || age + 1e-8 >= life) return;
  ctx.save();
  if (kind === 'fist') {
    let frame = 7;
    while (frame > 0 && age < PUNCH_FRAME_AT[frame]) frame--;
    const visibleDistance = contact ? Math.max(0, (contact.x - point.x) * aim.dirX + (contact.y - point.y) * aim.dirY) : 0;
    const travel = Math.min(visibleDistance, boss ? 136 : 95);
    const u = Math.min(1, Math.max(0, age / BRAWLER_FIST_FLIGHT));
    const advance = travel * (1 - (1 - u) ** 2);
    ctx.translate(position?.x ?? point.x + aim.dirX * advance, position?.y ?? point.y + aim.dirY * advance);
    ctx.rotate(Math.atan2(aim.dirY, aim.dirX));
    if (age > .187) ctx.globalAlpha *= (life - age) / (life - .187);
    const size = boss ? .94 : .71;
    drawCell(ctx, image, PUNCH_CELL, frame, size, size);
  } else {
    const frame = age < .032 ? 8 : age < .070 ? 9 : age < .118 ? 10 : 11;
    ctx.translate(point.x, point.y);
    ctx.rotate(Math.atan2(aim.dirY, aim.dirX));
    // The flash marks real damage immediately; it stays subordinate to the clenched fire fist.
    ctx.globalAlpha *= (age > .102 ? (life - age) / (life - .102) : 1) * .78;
    drawCell(ctx, image, CONTACT_CELL, frame, .58, .58);
  }
  ctx.restore();
}
