import type { HeroSprite, Troop } from '../catalog.ts';

import { HERO_SKILL_PRESETS } from './skill-presets.ts';
import type { HeroAttackStyle } from './skill-presets.ts';

export type { HeroAttackStyle } from './skill-presets.ts';
export type AttackStyle = Troop | HeroAttackStyle;
const heroStyles = new Set<AttackStyle>(Object.values(HERO_SKILL_PRESETS).map(({ active }) => active.currentFx));

export function isHeroAttackStyle(style: AttackStyle | undefined): style is HeroAttackStyle {
  return style !== undefined && heroStyles.has(style);
}

export function attackStyle(troop: Troop, hero?: HeroSprite): AttackStyle {
  const active = hero ? (hero in HERO_SKILL_PRESETS ? HERO_SKILL_PRESETS[hero as keyof typeof HERO_SKILL_PRESETS].active : undefined) : undefined;
  return active?.currentFx ?? troop;
}

export const SWING_FX_TIME = .38;
export const PROJECTILE_FADE_TIME = .20;
export const COMMAND_FX_TIME = .64;
