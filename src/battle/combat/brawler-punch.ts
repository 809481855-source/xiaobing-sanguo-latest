import type { Direction, Pos } from './model.ts';
import { ATTACK_DIRECTIONS, facingToward } from '../directional-actor.ts';

// Distances are world pixels; both forms use the shared melee release and defense.
export const BRAWLER_PUNCH = { reach: 132, bossReach: 158, damage: 29, windup: .28, cooldown: .76 } as const;
// Story boss only: enough to defeat ordinary troops even through their shield.
export const BRAWLER_BOSS_TROOP_DAMAGE = 1440;
export const BRAWLER_HERO = 'hero-brawler' as const;
export const BRAWLER_BODY = { w: 320, h: 272, footX: 160, footY: 258, height: 216 } as const;
// Contact pose hand center relative to the registered planted foot (atlas px).
const FISTS = [[-52,-195],[119,-158],[99,-107],[110,-92],[62,-137],[-90,-78],[-105,-136],[-96,-166]] as const;
export function brawlerPunchOrigin(feet: Pos, aim: Direction, scale: number): Pos {
  const facing = facingToward({ x: 0, y: 0 }, { x: aim.dirX, y: aim.dirY });
  const [dx, dy] = FISTS[ATTACK_DIRECTIONS.indexOf(facing === 'idle' ? 'south' : facing)];
  return { x: feet.x + dx * scale, y: feet.y + dy * scale };
}
