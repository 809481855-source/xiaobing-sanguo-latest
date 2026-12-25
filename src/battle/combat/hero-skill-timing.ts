import type { HeroSprite } from '../catalog.ts';

/** Minimum spacing between real releases across both armies, in seconds. */
export const HERO_SKILL_RELEASE_GAP = .12;

/** Recovery after release, before the next windup. Zhang Fei's channel overrides
 * this with its existing five-second channel and two-second recovery. */
export const HERO_SKILL_COOLDOWNS: Readonly<Partial<Record<HeroSprite, number>>> = {
  'hero-liu-bei': .40,
  'hero-cao-cao': .46,
  'hero-guan-yu': .44,
  'hero-zhang-fei': .42,
  'hero-lu-bu': .50,
  'hero-zhuge-liang': .48,
  'hero-sima-yi': .52,
  'hero-diao-chan': .38,
  'hero-zhou-yu': .54,
};

export function heroSkillCooldown(hero: HeroSprite, base: number) {
  return Math.max(base, HERO_SKILL_COOLDOWNS[hero] ?? base);
}
