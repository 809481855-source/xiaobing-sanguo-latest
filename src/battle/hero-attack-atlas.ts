import metrics from '../../assets/battle/hero-metrics.json' with { type: 'json' };
import bank from '../../assets/battle/hero-attacks/manifest.json' with { type: 'json' };
import type { HeroSprite } from './catalog.ts';
import type { AtlasImage } from './trimmed-atlas.ts';
import { ATTACK_DIRECTIONS } from './directional-actor.ts';

export const HERO_ATTACK_DIRECTIONS = ATTACK_DIRECTIONS;
export const HERO_ATTACK_CELL = metrics.atlas;
export const HERO_BODY_HEIGHT = metrics.bodyHeight;
export const GENERAL_SCALE = .7;
export const HERO_ATLAS_SCALE = metrics.atlasScale;
type SourceBodyLandmarks = (typeof metrics.sourceBodyCalibration.heroes)[keyof typeof metrics.sourceBodyCalibration.heroes];
export const HERO_SOURCE_BODY: Readonly<Partial<Record<HeroSprite, SourceBodyLandmarks>>> = metrics.sourceBodyCalibration.heroes;
export const HERO_VISUAL_SIZE_MULTIPLIERS: Readonly<Partial<Record<HeroSprite, number>>> = metrics.sourceBodyCalibration.visualSizeMultipliers;

/** Preserve the relative scale of the supplied PNGs, independent of headgear, weapons or cell size. */
export function heroSourceEyeHeight(hero: HeroSprite) {
  const marks = HERO_SOURCE_BODY[hero];
  const multiplier = HERO_VISUAL_SIZE_MULTIPLIERS[hero] ?? 1;
  return marks ? (marks.referenceSoleY - marks.referenceEyesY) * metrics.sourceBodyCalibration.sourcePixelScale * multiplier : undefined;
}

/** Atlas-pixel to logical-pixel ratio. One isotropic factor per hero for all poses. */
export function heroAtlasRenderScale(hero: HeroSprite) {
  const marks = HERO_SOURCE_BODY[hero];
  return marks ? heroSourceEyeHeight(hero)! / (HERO_ATTACK_CELL.footY - marks.attackEyeY) : HERO_ATLAS_SCALE;
}

/** The unstreamed portrait may have a different source grid, but uses the same body reference. */
export function heroFallbackRenderScale(hero: HeroSprite, footY: number, topY: number) {
  const marks = HERO_SOURCE_BODY[hero];
  return marks ? heroSourceEyeHeight(hero)! / (footY - marks.fallbackEyeY) : HERO_BODY_HEIGHT / (footY - topY);
}
export const HERO_PORTRAIT_HEAD_Y = { ...metrics.portraitHeadY, 'hero-scientist': 2, 'hero-brawler': 2 };
export const GUAN_YU_HEAD_Y = metrics.guanYuHeadY;
export type HeroAttackFacing = typeof HERO_ATTACK_DIRECTIONS[number];
export type HeroAttackArt = { image: AtlasImage; directions: Partial<Record<HeroAttackFacing, string>> };
export const heroAttackAtlases: Partial<Record<HeroSprite, { file: string; directions: HeroAttackArt['directions'] }>> = bank.heroes;
