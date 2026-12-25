import { BRAWLER_PUNCH } from './brawler-punch.ts';
import type { HeroSprite } from '../catalog.ts';
import type { CombatBoard, Soldier, Target } from './model.ts';

export const HERO_ATTACK_TIERS = ['far', 'mid', 'near'] as const;
export type HeroAttackTier = typeof HERO_ATTACK_TIERS[number];
export type HeroAttackLines = Readonly<Record<HeroAttackTier, number>>;

// Northernmost boundary of each radius, measured along the general's centerline.
export const DEFENSE_HERO_ATTACK_LINES: HeroAttackLines = { far: 260, mid: 465, near: 600 };

export const HERO_ATTACK_TIER = {
  'hero-zhuge-liang': 'far', 'hero-sima-yi': 'far', 'hero-diao-chan': 'far',
  'hero-cao-cao': 'mid', 'hero-guan-yu': 'mid', 'hero-zhou-yu': 'mid', 'hero-zhang-fei': 'mid',
  'hero-scientist': 'far', 'hero-brawler': 'near',
  'hero-liu-bei': 'near', 'hero-lu-bu': 'near',
} as const satisfies Record<HeroSprite, HeroAttackTier>;

type HeroRangeBoard = Pick<CombatBoard, 'heroAttackLines'>;

/** The range indicator and the actual targeting check share this world-space radius. */
export function heroAttackRadius(board: HeroRangeBoard, unit: Soldier): number | undefined {
  if (unit.hero === 'hero-brawler' && unit.team === 'ally') return BRAWLER_PUNCH.reach;
  if (!board.heroAttackLines || !unit.hero || unit.team !== 'ally') return undefined;
  return Math.max(0, unit.y - board.heroAttackLines[HERO_ATTACK_TIER[unit.hero]]);
}

/** Only controls starting/retargeting a general's attack, not existing projectiles or splash. */
export function inHeroAttackRange(board: HeroRangeBoard, unit: Soldier, target: Target) {
  const radius = heroAttackRadius(board, unit);
  return radius === undefined || target.kind === 'cart' || (target.x - unit.x) ** 2 + (target.y - unit.y) ** 2 <= radius ** 2;
}
