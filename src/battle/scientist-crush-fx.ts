import { SCIENTIST_CRUSH, scientistCrushWidthScale } from './combat/scientist-crush.ts';
import type { ScientistCrushBurst, ScientistCrushCast, ScientistCrushFlight, ScientistCrushVisual } from './combat/scientist-crush.ts';
import type { Pos } from './combat/model.ts';
import { clamp } from './layout.ts';

export type ScientistCrushArt = { cast: CanvasImageSource; wake: CanvasImageSource; burst: CanvasImageSource };
export const SCIENTIST_CRUSH_ATLAS = { cast: { cols: 5, cell: 112 }, wake: { cols: 8, cell: 112 }, burst: { cols: 8, cell: 144 } } as const;
const C = SCIENTIST_CRUSH;
const HELD_ORB_RELEASE_SIZE = 83;
const FPS = 60;
const BURST_TIMES = [0,.028,.068,.112,.16,.205,.25,.294,.34,.385,.43,.483,.55,.63,.72,.81];
const BURST_W = [223,249,282,304,326,342,356,367,381,388,380,370,347,319,294,267];
const BURST_RATIO = [.96,.90,.88,.86,.83,.80,.77,.74,.72,.71,.71,.68,.66,.64,.64,.64];
const BURST_ALPHA = [.96,1,1,1,1,1,1,1,1,.97,.91,.82,.66,.45,.26,.12];
const smooth = (a: number, b: number, t: number) => {
  const p = clamp((t - a) / (b - a), 0, 1);
  return p * p * (3 - 2 * p);
};

/** Alpha padding comes from the reviewed atlas; never clip against a character or launch plane. */
function paint(ctx: CanvasRenderingContext2D, art: ScientistCrushArt, strip: keyof ScientistCrushArt, frame: number,
  p: Pos, width: number, height: number, angle = 0, opacity = 1, ground = false, fitX = 1) {
  if (opacity < .015) return;
  const { cols, cell } = SCIENTIST_CRUSH_ATLAS[strip];
  const w = width * 1.5, h = height * 1.5;
  ctx.save(); ctx.globalAlpha = opacity;
  ctx.translate(p.x, p.y);
  if (ground) ctx.scale(fitX, h / w);
  if (angle) ctx.rotate(angle);
  ctx.drawImage(art[strip], (frame % cols) * cell, Math.floor(frame / cols) * cell, cell, cell,
    -w / 2, -(ground ? w : h) / 2, w, ground ? w : h);
  ctx.restore();
}

export function drawScientistCrushCharge(ctx: CanvasRenderingContext2D, art: ScientistCrushArt, cast: ScientistCrushCast, time: number, posed = false) {
  const angle = Math.atan2(cast.aim.dirY, cast.aim.dirX);
  if (cast.releasedAt !== undefined) {
    const t = time - cast.releasedAt;
    if (t < 0 || t >= C.muzzleTime) return;
    const p = smooth(0, C.muzzleTime, t);
    paint(ctx, art, 'cast', 7, cast.anchor, 104 - 42 * p, 104 - 42 * p, 0, 1 - p);
  } else {
    const age = time - cast.at;
    const g = smooth(0, C.windup, age), size = 44 + 54 * g;
    const held = 58 + (HELD_ORB_RELEASE_SIZE - 58) * g;
    if (posed) paint(ctx, art, 'cast', 8 + Math.floor(Math.max(0, age) * 42) % 12, cast.anchor, held, held, angle);
    paint(ctx, art, 'cast', Math.min(6, Math.floor(g * 7)), cast.anchor, size, size, angle + g * .75 - .32, .49 + .5 * g);
  }
}

function drawFlight(ctx: CanvasRenderingContext2D, art: ScientistCrushArt, shot: ScientistCrushFlight, time: number, compact: boolean) {
  const age = time - shot.at, angle = Math.atan2(shot.dirY, shot.dirX);
  if (age < 0) return;
  const point = (d: number, offset = 0): Pos => ({ x: shot.origin.x + shot.dirX * d - shot.dirY * offset,
    y: shot.origin.y + shot.dirY * d + shot.dirX * offset });
  // Birth times are measured in the flight clock, not produced by the renderer or attached to the head.
  const cadence = compact ? .078 : .055;
  const last = Math.min(age, shot.distance / C.speed);
  const first = Math.max(0, Math.ceil((age - C.wakeLife - .045) / cadence));
  for (let i = first; .045 + i * cadence < last; i++) {
    const birth = .045 + i * cadence, t = age - birth;
    if (t <= .025 || t >= C.wakeLife) continue;
    const p = smooth(.02, C.wakeLife, t), strength = smooth(.025,.085,t) * (1-smooth(.13,C.wakeLife,t));
    const side = i % 2 === 0 ? -1 : 1;
    const f = Math.min(3, Math.floor(p * 4));
    paint(ctx, art, 'wake', 24 + f, point(birth * C.speed - 12, -side * 4 * p),
      97 + 44 * p, 45 + 24 * p, angle + side * .14, .51 * strength);
    if (i % 2 === 0 && !compact) paint(ctx, art, 'wake', 28 + f, point(birth * C.speed - 6, -side * 4 * p),
      82 + 30 * p, 57 + 23 * p, angle + side * .11, .50 * strength);
  }
  const p = point(shot.distance);
  if (shot.end) {
    if (!shot.end.contact) {
      const t = time - shot.end.at, alpha = 1 - smooth(0,.24,t);
      paint(ctx, art, 'cast', 8 + (Math.floor(age * 42) % 12), p, 178 * (.79 + .21 * alpha), 178 * (.79 + .21 * alpha), angle, alpha);
    }
    return;
  }
  const loop = age / .36, width = Math.min(41 + 148 * smooth(.018,.20,age), (shot.distance + 27) * 1.19);
  paint(ctx, art, 'wake', Math.floor(loop * 24) % 24, point(shot.distance - 10),
    width, 81 + 8 * Math.sin(loop * 2 * Math.PI), angle, .99 * smooth(0,.105,age));
  const fullSize = 171 + 15 * smooth(0,.21,shot.distance / C.shotRange);
  const diameter = shot.fromThrow ? HELD_ORB_RELEASE_SIZE + (fullSize - HELD_ORB_RELEASE_SIZE) * smooth(0,.085,age) : fullSize;
  paint(ctx, art, 'cast', 8 + (Math.floor(age * 42) % 12), p, diameter, diameter, angle);
}

function drawBurst(ctx: CanvasRenderingContext2D, art: ScientistCrushArt, blast: ScientistCrushBurst, time: number) {
  const age = time - blast.at;
  if (age < 0 || age >= C.burstTime) return;
  let i = BURST_TIMES.length - 1;
  while (i > 0 && age < BURST_TIMES[i]) i--;
  const j = Math.min(i + 1, BURST_TIMES.length - 1);
  const q = i === j ? 0 : smooth(BURST_TIMES[i], BURST_TIMES[j], age);
  const sample = (a: readonly number[]) => a[i] + (a[j] - a[i]) * q;
  const width = sample(BURST_W), fit = scientistCrushWidthScale(blast);
  paint(ctx, art, 'burst', Math.min(56, Math.floor(age * FPS + 1e-7)),
    { x: blast.x, y: blast.y + 25 * smooth(.045, .76, age) }, width, width * sample(BURST_RATIO), -.20 + age * .91,
    sample(BURST_ALPHA) * (1 - smooth(.81, C.burstTime, age)), true, fit);
  if (age > .24) {
    const tail = 1 - smooth(.36,.91,age);
    paint(ctx, art, 'wake', 31, { x: blast.x, y: blast.y + 29 }, 237 + 93 * (1 - tail), 174 + 49 * (1 - tail),
      .37 + age * .68, .48 * tail, true, fit);
  }
}

export function drawScientistCrush(ctx: CanvasRenderingContext2D, art: ScientistCrushArt, fx: ScientistCrushVisual, time: number, compact: boolean) {
  if (fx.flight) drawFlight(ctx, art, fx.flight, time, compact);
  if (fx.burst) drawBurst(ctx, art, fx.burst, time);
}
