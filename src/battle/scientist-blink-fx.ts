import { SCIENTIST_BLINK } from './combat/scientist-blink.ts';
import type { Impact, Pos, Soldier } from './combat/model.ts';
import type { ScientistCast } from './combat/scientist-blink.ts';
import type { HeroFrame } from './hero-sprite.ts';
import { scientistOrbAt } from './scientist-anatomy.ts';
import { clamp } from './layout.ts';

export const SCIENTIST_VFX_CELL = 144;
const CENTER = 72;
const smooth = (a: number, b: number, t: number) => {
  const p = clamp((t - a) / (b - a), 0, 1);
  return p * p * (3 - 2 * p);
};

export function scientistBossBodyAlpha(boss: Soldier | undefined, animationAlpha: number) {
  return boss?.scientistUntargetableUntil === undefined ? animationAlpha : Math.min(animationAlpha, .45);
}

export type ScientistPose = { alpha: number; scale: number; dx: number; dy: number; tilt: number };
export function scientistBlinkPose(cast: ScientistCast, time: number): ScientistPose {
  const age = time - cast.at;
  const { leave, exit, lunge, hit, rewind, home } = SCIENTIST_BLINK;
  const fade = smooth(.06, leave, age), resolve = smooth(exit, lunge + .02, age);
  const tuck = smooth(rewind + .055, home, age), restore = smooth(home, home + .22, age);
  const strike = smooth(lunge - .02, hit + .02, age) * (1 - smooth(hit + .03, hit + .23, age));
  const activeStrike = cast.triedStrike && cast.releaseAt === undefined ? 0 : strike;
  const drift = activeStrike * 10;
  const dir = cast.direction;
  if (age < leave) return { alpha: 1 - fade, scale: 1 - .31 * fade, dx: 0, dy: -20 * fade, tilt: fade * .09 };
  if (age >= home) return { alpha: .28 + .72 * restore, scale: .86 + .14 * restore, dx: 0, dy: -9 * (1 - restore), tilt: 0 };
  if (age >= rewind) return { alpha: 1 - tuck, scale: 1 - .31 * tuck, dx: 0, dy: -20 * tuck, tilt: .09 * tuck };
  // The actor has moved once, but stays a pale readable shadow while the departure cloud dies away.
  return { alpha: .23 + .77 * resolve, scale: .84 + .16 * resolve,
    dx: drift * dir.dirX, dy: drift * dir.dirY - 8 * (1 - resolve), tilt: dir.dirX * .12 * activeStrike };
}

function cel(ctx: CanvasRenderingContext2D, image: CanvasImageSource, frame: number, p: Pos,
  size: number, alpha = 1, angle = 0, offset = 0) {
  if (alpha <= 0) return;
  ctx.save(); ctx.globalAlpha = clamp(alpha, 0, 1); ctx.translate(p.x, p.y);
  if (angle) ctx.rotate(angle);
  const side = SCIENTIST_VFX_CELL;
  ctx.drawImage(image, (frame % 4) * side, Math.floor(frame / 4) * side, side, side,
    offset - CENTER / side * size, -size / 2, size, size);
  ctx.restore();
}

/** Frame 5 is the cold implosion at the origin, never a combat impact. */
function departure(ctx: CanvasRenderingContext2D, image: CanvasImageSource, foot: Pos, age: number, strength = 1) {
  if (age < .055 || age >= 1.06) return;
  const p = { x: foot.x, y: foot.y - 72 };
  const frame = age < .124 ? 0 : age < .192 ? 1 : age < .346 ? 2 : age < .38 ? 3 : age < .45 ? 4 : age < .53 ? 5 : age < .61 ? 6 : 7;
  const grow = .6 + .4 * smooth(.055, .24, age), fall = smooth(.53, .79, age);
  const size = 220 * grow * (1 - .27 * fall) * (frame === 5 ? .84 : 1);
  const alpha = smooth(.055, .146, age) * (1 - smooth(.64, 1.06, age)) * strength;
  // Keep the lens glint horizontal as in the original; only the initial smoke twists.
  cel(ctx, image, frame, p, size, alpha, frame < 2 ? -.28 + .95 * age : 0);
}

function emergence(ctx: CanvasRenderingContext2D, image: CanvasImageSource, foot: Pos, age: number, strength = 1) {
  if (age < 0 || age >= .47) return;
  const frame = age < .06 ? 8 : age < .18 ? 9 : age < .29 ? 10 : 11;
  const size = 117 + 38 * smooth(0, .12, age) - 25 * smooth(.21, .47, age);
  cel(ctx, image, frame, { x: foot.x, y: foot.y - 67 }, size,
    (.34 + .66 * smooth(0, .09, age)) * (1 - smooth(.20, .47, age)) * strength, -.2 + .7 * age);
}

export function drawScientistBlink(ctx: CanvasRenderingContext2D, image: CanvasImageSource, cast: ScientistCast, time: number) {
  const age = time - cast.at;
  const { leave, exit, rewind, home } = SCIENTIST_BLINK;
  departure(ctx, image, cast.origin, age);
  if (age >= leave && age < exit) {
    const fade = 1 - smooth(exit - .14, exit, age);
    const a = (.19 + .07 * Math.sin((age - leave) * 11)) * fade;
    cel(ctx, image, 8, { x: cast.landing.x, y: cast.landing.y - 64 }, 91, a, age * 1.1);
  }
  emergence(ctx, image, cast.landing, age - exit);
  const back = age - rewind;
  // The return is a compact echo of the same effect, not a second strike.
  departure(ctx, image, cast.landing, back < .3 ? back : .3 + (back - .3) * 1.8, .82);
  emergence(ctx, image, cast.origin, age - home, .85);
}

export function drawScientistMuzzle(ctx: CanvasRenderingContext2D, image: CanvasImageSource, boss: Soldier,
  frame: HeroFrame, feet: Pos, scale: number, tilt: number, time: number) {
  const cast = boss.scientistCast;
  if (!frame.source || (!boss.storyBossForm && boss.hero !== 'hero-scientist') || cast?.releaseAt === undefined || !cast.contact) return;
  const age = time - cast.releaseAt;
  if (age < 0 || age >= .132) return;
  const index = frame.source.x / frame.w + 4 * frame.source.y / frame.h;
  const { x, y } = scientistOrbAt(boss.storyBossForm ?? 1, index, feet, scale, tilt);
  const tx = cast.contact.x - x, ty = cast.contact.y - y;
  const size = clamp(16 + Math.hypot(tx, ty), 38, 96);
  cel(ctx, image, 12, { x, y }, size, 1 - smooth(.032, .132, age), Math.atan2(ty, tx), size * .27);
}

export function drawScientistHit(ctx: CanvasRenderingContext2D, image: CanvasImageSource | undefined, hit: Impact, time: number) {
  const age = time - hit.at;
  if (!image || age < 0 || age >= .46) return;
  const frame = age < .095 ? 13 : age < .19 ? 14 : 15;
  const alpha = 1 - smooth(.115, .46, age);
  const side = hit.direction?.dirX ?? 0, depth = hit.direction?.dirY ?? 0;
  const p = { x: hit.x - side * 6, y: hit.y - depth * 4 };
  cel(ctx, image, frame, p, frame === 13 ? 72 + 14 * smooth(0, .056, age) : 69, alpha,
    Math.atan2(depth, side) * .17);
}
