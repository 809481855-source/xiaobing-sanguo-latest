import { facingToward } from './directional-actor.ts';
import type { Facing } from './directional-actor.ts';
import { GENERAL_SCALE, HERO_BODY_HEIGHT } from './hero-attack-atlas.ts';
import type { Direction, Pos } from './combat/model.ts';

export const SCIENTIST_DIRECTIONS: readonly Exclude<Facing, 'idle'>[] =
  ['south', 'south-east', 'east', 'north-east', 'north', 'north-west', 'west', 'south-west'];
export const SCIENTIST_BODY = { w: 160, h: 224, footX: 80, footY: 220, height: 216 } as const;
export const SCIENTIST_WORLD_SCALE = 2 * GENERAL_SCALE * HERO_BODY_HEIGHT / SCIENTIST_BODY.height;
const ORBS = {
  1: [[47, 110], [55, 111], [107, 112], [129, 109], [124, 111], [37, 112], [43, 112], [38, 111]],
  2: [[47, 110], [55, 111], [105, 113], [130, 110], [121, 112], [37, 112], [43, 112], [38, 112]],
} as const;

/** Original orb centers measured on the same eight-direction stills used by the actor. */
export function scientistOrbAt(form: 1 | 2, index: number, feet: Pos, scale = SCIENTIST_WORLD_SCALE, tilt = 0): Pos {
  const [x, y] = ORBS[form][index];
  const dx = (x - SCIENTIST_BODY.footX) * scale, dy = (y - SCIENTIST_BODY.footY) * scale;
  return { x: feet.x + dx * Math.cos(tilt) - dy * Math.sin(tilt), y: feet.y + dx * Math.sin(tilt) + dy * Math.cos(tilt) };
}

export function scientistAimOrb(form: 1 | 2, aim: Direction, feet: Pos, scale = SCIENTIST_WORLD_SCALE) {
  const facing = facingToward({ x: 0, y: 0 }, { x: aim.dirX, y: aim.dirY });
  return scientistOrbAt(form, SCIENTIST_DIRECTIONS.indexOf(facing === 'idle' ? 'south' : facing), feet, scale);
}
