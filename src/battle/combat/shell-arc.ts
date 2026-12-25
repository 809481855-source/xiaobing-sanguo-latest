import { ARENA, COMBAT_STEP } from './config.ts';
import { hitY } from './damage.ts';
import type { Direction, Pos, Target } from './model.ts';

export type ShellLanding = Readonly<Pos & { groundY: number }>;
type ShellArc = Readonly<{
  from: Readonly<Pos>; landing: ShellLanding; bowX: number; bowY: number; ticks: number;
}>;
export type ShellFlight = { readonly arc: ShellArc; tick: number };

const limit = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

/** Freeze one bounded prediction and a screen-space parabola at the muzzle. */
export function planShellFlight(from: Pos, target: Target, speed: number, cartX: number): ShellFlight {
  const y = hitY(target);
  const move = target.kind === 'soldier' ? target.lastMove : undefined;
  let x2 = target.x, y2 = y, groundY = target.y;
  if (move && (move.x || move.y)) {
    const stepDistance = Math.hypot(move.x, move.y);
    // Refine against the predicted distance once; never update the plan in flight.
    for (let pass = 0; pass < 2; pass++) {
      const estimate = Math.hypot(x2 - from.x, y2 - from.y) / speed;
      const leadSteps = Math.min(estimate / COMBAT_STEP, .48 / COMBAT_STEP, 76 / stepDistance);
      x2 = limit(target.x + move.x * leadSteps, Math.min(target.x, ARENA.left), Math.max(target.x, ARENA.right));
      groundY = limit(target.y + move.y * leadSteps, Math.min(target.y, ARENA.top), Math.max(target.y, ARENA.bottom));
      y2 = y + groundY - target.y;
    }
  }
  const dx = x2 - from.x, dy = y2 - from.y;
  const distance = Math.hypot(dx, dy);
  // Tilt the projection out from each barrel so even a straight-up shot reads as a lob.
  const side = from.x <= cartX ? -1 : 1;
  const nx = distance ? -dy / distance : 0, ny = distance ? dx / distance : 0;
  const curve = side * Math.min(65, distance * .20);
  const lift = Math.min(53, distance * .137);
  return { tick: 0, arc: {
    from: { x: from.x, y: from.y }, landing: { x: x2, y: y2, groundY },
    bowX: nx * curve, bowY: ny * curve - lift,
    ticks: Math.max(1, Math.ceil(distance / (speed * COMBAT_STEP) - 1e-8)),
  } };
}

export function sampleShellArc(arc: ShellArc, progress: number): Pos & Direction {
  const { from, landing, bowX, bowY } = arc;
  const t = limit(progress, 0, 1);
  const dx = landing.x - from.x, dy = landing.y - from.y;
  const bow = 4 * t * (1 - t), slope = 4 * (1 - 2 * t);
  const vx = dx + bowX * slope, vy = dy + bowY * slope;
  const speed = Math.hypot(vx, vy);
  return {
    x: t === 1 ? landing.x : from.x + dx * t + bowX * bow,
    y: t === 1 ? landing.y : from.y + dy * t + bowY * bow,
    dirX: speed ? vx / speed : 0, dirY: speed ? vy / speed : -1,
  };
}
