import type { HeroAttackStyle } from './attack-style.ts';
import type { Direction, Pos } from './model.ts';

type Skill = Readonly<{ flightWidth: number; flightHeight: number; along: number; across: number; speed: number;
  carry: number; burst: number; maxTargets?: number; burstAlong?: number; split?: number; splitReach?: number; windup?: number; beam?: true }>;
/** Logical art sizes, swept body footprint and impact radius share one world-space profile. The trails don't deal damage. */
export const HERO_SKILLS: Readonly<Record<HeroAttackStyle, Skill>> = {
  twin: { flightWidth: 114, flightHeight: 101, along: 55, across: 45, speed: 985, carry: 100, burst: 0, maxTargets: 2 },
  iron: { flightWidth: 116, flightHeight: 112, along: 62.5, across: 50, speed: 940, carry: 105, burst: 0, maxTargets: 2 },
  jade: { flightWidth: 110, flightHeight: 154, along: 23, across: 53, speed: 1000, carry: 85, burst: 0, maxTargets: 2 },
  thunder: { flightWidth: 112, flightHeight: 50, along: 7, across: 17, speed: 0, carry: 0, burst: 0, beam: true },
  halberd: { flightWidth: 126, flightHeight: 107, along: 42, across: 39, speed: 870, carry: 95, burst: 56, split: .5, splitReach: 250 },
  wind: { flightWidth: 112, flightHeight: 112, along: 39, across: 39, speed: 780, carry: 116, burst: 66, split: .6, splitReach: 300 },
  shadow: { flightWidth: 116, flightHeight: 113, along: 60, across: 45, speed: 830, carry: 104, burst: 65.5, burstAlong: 76 },
  petal: { flightWidth: 108, flightHeight: 108, along: 33, across: 31, speed: 1090, carry: 95, burst: 90, windup: 1 },
  flame: { flightWidth: 128, flightHeight: 134, along: 60, across: 55, speed: 940, carry: 106, burst: 66.5, burstAlong: 79.5 },
};
// Media are optional on the renderer; the reviewed world-space footprints remain authoritative.
const ENHANCED_STYLES = { twin: true, iron: true, shadow: true, flame: true } as const;
export type EnhancedHeroStyle = keyof typeof ENHANCED_STYLES;
export function isEnhancedHeroStyle(style: HeroAttackStyle): style is EnhancedHeroStyle {
  return Object.prototype.hasOwnProperty.call(ENHANCED_STYLES, style);
}
export const HERO_ENHANCED_TRAIL_TIME = .265;
export const HERO_EFFECT_TIME = .34;
export const HERO_BEAM_TIME = .20;
export const THUNDER_CHANNEL = { duration: 5, cooldown: 2, interval: .5, maxTargets: 15, hopReach: 200 } as const;
export const HERO_MUZZLE_TIME = .14;
export const HERO_DISSOLVE_TIME = .24;
export const HERO_GRAZE_SCALE = .30;
export const HERO_ORBIT_TOUCH = 13;
export const HERO_SPLIT_SPEED = 1010;
export const HERO_SPLIT_SCALE = .46;
export const HERO_WAVE_TRAIL_TIME = .17;

export function heroOrbit(point: Pos, traveled: number, index: number): Pos {
  const radius = Math.min(47, 25 + traveled * .28);
  const angle = traveled * .031 + index * Math.PI * 2 / 3 + .55;
  return { x: point.x + Math.cos(angle) * radius, y: point.y + Math.sin(angle) * radius * .92 };
}

export function heroDirection(from: Pos, to: Pos, fallback: Direction): Direction {
  const dx = to.x - from.x, dy = to.y - from.y;
  const distance = Math.hypot(dx, dy);
  return distance > 1e-8 ? { dirX: dx / distance, dirY: dy / distance } : fallback;
}
