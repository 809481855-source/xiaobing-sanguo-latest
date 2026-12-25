import { heroCaoCaoVfx, heroLiuBeiVfx, heroSkillEnhanced, heroSkillFlightLoops, heroSkillLifecycle, heroSkillParticles, heroSkillSequences } from '../hero-skill-sequence.ts';
import type { HeroSkillImageKey } from '../hero-skill-sequence.ts';
import { runtimeAtlas } from '../trimmed-atlas.ts';
import { guanYuNormalVfx } from '../guan-yu-normal-fx.ts';

/** Ordinary skill clip keys map to logical sources, then to shared physical atlas pages. */
export const HERO_SKILL_SOURCES = Object.entries({ ...heroSkillSequences, particles: heroSkillParticles, enhanced: heroSkillEnhanced, flightLoops: heroSkillFlightLoops, ...heroSkillLifecycle, ...heroCaoCaoVfx, ...heroLiuBeiVfx, ...guanYuNormalVfx }).map(([style, clip]) =>
  [style as HeroSkillImageKey, `assets/battle/vfx/${clip.file}`] as const);

export const HERO_SKILL_IMAGES = HERO_SKILL_SOURCES.map(([key, source]) => [key, runtimeAtlas(source)] as const);
