import { facingToward } from './directional-actor.ts';
import type { Direction, Pos } from './combat/model.ts';
import { SCIENTIST_BODY, SCIENTIST_WORLD_SCALE, scientistAimOrb } from './scientist-anatomy.ts';

export const SCIENTIST_THROW = { width: 192, columns: 5, raisedAt: .14, swingAt: .35, followAt: .058 } as const;
export const SCIENTIST_THROW_DIRECTIONS = ['south', 'south-west', 'south-east'] as const;
type WindingPhase = 0 | 1 | 2;
export type ScientistThrowPhase = WindingPhase | 3 | 4;

// Palm/orb centers measured in original body coordinates; atlas side padding is not part of the anchor.
// Columns 0–2 carry the orb above the palm. Column 3 hands it off at the fingertips.
const PALMS = {
  1: [[[41, 126], [24, 73], [59, 104], [28, 120]], [[40, 131], [17, 80], [17, 105], [0, 120]], [[45, 125], [31, 81], [76, 106], [150, 131]]],
  2: [[[39, 120], [27, 76], [51, 104], [35, 116]], [[32, 123], [14, 76], [15, 104], [8, 121]], [[38, 125], [23, 73], [75, 104], [151, 128]]],
} as const;

export function scientistThrowRow(aim: Direction) {
  const facing = facingToward({ x: 0, y: 0 }, { x: aim.dirX, y: aim.dirY });
  if (facing === 'idle' || facing === 'south') return 0;
  if (facing === 'south-west') return 1;
  if (facing === 'south-east') return 2;
  return -1;
}

export function scientistThrowWindup(age: number): WindingPhase {
  return age < SCIENTIST_THROW.raisedAt ? 0 : age < SCIENTIST_THROW.swingAt ? 1 : 2;
}

export function scientistThrowPhase(at: number, releasedAt: number | undefined, time: number): ScientistThrowPhase {
  if (releasedAt === undefined || time < releasedAt) return scientistThrowWindup(time - at);
  return time - releasedAt < SCIENTIST_THROW.followAt ? 3 : 4;
}

/** The true shot uses the same world-space point painted just in front of the pose's fingers. */
export function scientistThrowHand(form: 1 | 2, aim: Direction, feet: Pos, phase: WindingPhase | 3, scale = SCIENTIST_WORLD_SCALE): Pos {
  const row = scientistThrowRow(aim);
  if (row === -1) return scientistAimOrb(form, aim, feet, scale);
  const [x, y] = PALMS[form][row][phase];
  return { x: feet.x + (x - SCIENTIST_BODY.footX) * scale,
    y: feet.y + (y - SCIENTIST_BODY.footY) * scale };
}
