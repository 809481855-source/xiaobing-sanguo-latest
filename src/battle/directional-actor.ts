import type { Pos } from './combat/model.ts';

// Canvas: +x right, +y down. Rotate clockwise in eight 45-degree sectors.
const OCTANTS = ['east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north', 'north-east'] as const;
export type Facing = typeof OCTANTS[number] | 'idle';
export const ATTACK_DIRECTIONS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'] as const satisfies readonly Exclude<Facing, 'idle'>[];

export function facingToward(origin: Pos, target?: Pos): Facing {
  if (!target) return 'idle';
  const dx = target.x - origin.x, dy = target.y - origin.y;
  if (dx === 0 && dy === 0) return 'idle';
  return OCTANTS[(Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) + OCTANTS.length) % OCTANTS.length];
}
