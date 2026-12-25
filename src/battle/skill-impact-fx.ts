import { HERO_EFFECT_TIME, isEnhancedHeroStyle } from './combat/hero-skill-rules.ts';
import { drawCaoCaoVfx, drawEnhancedHeroHit, drawHeroSkillFrame } from './hero-skill-sequence.ts';
import type { HeroSkillArt } from './hero-skill-sequence.ts';
import { isHeroAttackStyle } from './combat/attack-style.ts';
import type { HeroAttackStyle } from './combat/attack-style.ts';
import type { Impact } from './combat/model.ts';
import { drawGuanYuContact } from './guan-yu-normal-fx.ts';

const clamp = (n: number) => Math.max(0, Math.min(1, n));
const fade = (age: number, length: number, power = 1) => (1 - clamp(age / length)) ** power;

export const SKILL_BURST_TIME = HERO_EFFECT_TIME;
export const SKILL_REACTION_TIME = .115;

const WEIGHT = {
  twin: .9, iron: 1.1, jade: 1.3, halberd: 1.5, thunder: 1.5, flame: 1, wind: .7, shadow: .8, petal: .65,
} satisfies Record<HeroAttackStyle, number>;

type Context = CanvasRenderingContext2D;
export type SkillImpact = Impact & { style: HeroAttackStyle; kind: 'melee' | 'wave' };

export function isSkillImpact(hit: Impact): hit is SkillImpact {
  return (hit.kind === 'melee' || hit.kind === 'wave') && isHeroAttackStyle(hit.style);
}

export function impactDirection(hit: SkillImpact) {
  return hit.direction ?? { dirX: 0, dirY: hit.team === 'ally' ? -1 : 1 };
}

// Recoil is a sprite pose only; this never writes to the body, physics or damage clock.
export function skillHitPose(hit: SkillImpact, time: number) {
  const age = time - hit.at;
  if (age < 0 || age >= SKILL_REACTION_TIME) return undefined;
  const p = age / SKILL_REACTION_TIME;
  const recoil = (1 - p) ** 1.7 * WEIGHT[hit.style];
  const { dirX, dirY } = impactDirection(hit);
  const accent = hit.kind === 'wave' ? 1.27 : 1;
  return { dx: dirX * 10 * recoil * accent, dy: dirY * 7 * recoil * accent, squash: .09 * recoil * accent, tilt: dirX * .14 * recoil };
}

/** A low, faint echo of the same PNG contact sheet, below living units. */
export function drawSkillGround(ctx: Context, hit: SkillImpact, time: number, art?: HeroSkillArt) {
  const age = time - hit.at;
  if ((art?.enhanced && isEnhancedHeroStyle(hit.style)) || hit.skillMark || !art?.[hit.style] || age < 0 || age >= SKILL_BURST_TIME) return;
  const p = age / SKILL_BURST_TIME;
  ctx.save();
  ctx.translate(hit.x, hit.groundY ?? hit.y + 21);
  ctx.globalAlpha = fade(age, SKILL_BURST_TIME, 1.45) * .22;
  drawHeroSkillFrame(ctx, art, hit.style, 'hit', p, .79 + p * .23, .25);
  ctx.restore();
}

export function drawSkillBurst(ctx: Context, hit: SkillImpact, time: number, detailed = true, art?: HeroSkillArt) {
  const age = time - hit.at;
  const enhanced = art?.enhanced && isEnhancedHeroStyle(hit.style);
  if (hit.skillMark === 'area' || age < 0 || age >= SKILL_BURST_TIME) return;
  if (art?.guanYuNormal && hit.style === 'jade' && hit.kind === 'wave' && (hit.skillMark === 'jade-big' || hit.skillMark === 'jade-small')) {
    drawGuanYuContact(ctx, art.guanYuNormal, hit.skillMark === 'jade-small' ? 'small' : 'big', hit, impactDirection(hit), age, detailed);
    return;
  }
  if (!enhanced && !art?.[hit.style] && !(hit.style === 'iron' && art?.caoImpact)) return;
  const { dirX, dirY } = impactDirection(hit);
  const p = age / SKILL_BURST_TIME;
  if (!enhanced && !detailed && p > .45) return;
  ctx.save();
  ctx.translate(hit.x, hit.y);
  ctx.rotate(Math.atan2(dirY, dirX));
  if (hit.style === 'iron' && art?.caoImpact) {
    ctx.globalAlpha = p < .65 ? 1 : (1 - p) / .35;
    drawCaoCaoVfx(ctx, art.caoImpact, 'caoImpact', p, 130);
  } else if (!drawEnhancedHeroHit(ctx, art, hit.style, p, detailed)) {
    ctx.globalAlpha = (p < .55 ? 1 : (1 - p) / .45) * (detailed ? 1 : .73);
    const clip = hit.style === 'wind' && hit.skillMark && art?.satellite ? 'satellite' : hit.style;
    const scale = hit.skillMark === 'graze' ? .28 : hit.skillMark === 'split' && clip !== 'satellite' ? .53 : 1;
    drawHeroSkillFrame(ctx, art, clip, 'hit', p, scale * (detailed ? (hit.critical ? 1.09 : 1) : .56));
  }
  ctx.restore();
}
