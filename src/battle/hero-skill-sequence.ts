import { drawAtlasCell } from './trimmed-atlas.ts';
import type { AtlasImage } from './trimmed-atlas.ts';
import manifest from '../../assets/battle/vfx/hero-skill-sequences.json' with { type: 'json' };
import enhanced from '../../assets/battle/vfx/hero-skill-enhanced.json' with { type: 'json' };
import flightLoops from '../../assets/battle/vfx/hero-skill-flight-loops.json' with { type: 'json' };
import caoCao from '../../assets/battle/vfx/cao-cao-vfx.json' with { type: 'json' };
import liuBei from '../../assets/battle/vfx/liu-bei-cross.json' with { type: 'json' };
import type { HeroAttackStyle } from './combat/attack-style.ts';
import { HERO_SKILLS, isEnhancedHeroStyle }
  from './combat/hero-skill-rules.ts';
import type { EnhancedHeroStyle } from './combat/hero-skill-rules.ts';

export type HeroClipKey = keyof typeof manifest.styles;
export type HeroSkillStage = keyof typeof manifest.lifecycle;
export type HeroSkillImageKey = HeroClipKey | 'particles' | 'enhanced' | 'flightLoops' | keyof typeof caoCao | keyof typeof liuBei | 'guanYuNormal' | HeroSkillStage;
export type HeroSkillArt = Partial<Record<HeroSkillImageKey, AtlasImage>>;
export const heroCaoCaoVfx = caoCao;
export const heroLiuBeiVfx = liuBei;
export const heroSkillSequences = manifest.styles;
export const heroSkillFlightLoops = flightLoops;
export const heroSkillEnhanced = enhanced;
export const heroSkillParticles = manifest.particles;
export const heroSkillLifecycle = manifest.lifecycle;
const clamp = (p: number) => Math.min(1, Math.max(0, p));

/** Preserve equal arms by drawing the authored cross without nonuniform scaling. */
export function drawLiuBeiCross(ctx: CanvasRenderingContext2D, image: AtlasImage, progress: number, size: number) {
  const { cell, columns, frames } = liuBei.liuBeiFlight;
  const index = Math.min(frames - 1, Math.floor(clamp(progress) * frames));
  drawAtlasCell(ctx, image, index % columns * cell, Math.floor(index / columns) * cell, cell, cell,
    -size / 2, -size / 2, size, size);
}

/** The reviewed Cao Cao frames are independent RGBA sheets; frame zero is the launch. */
export function drawCaoCaoVfx(ctx: CanvasRenderingContext2D, image: AtlasImage,
  kind: keyof typeof caoCao, progress: number, size: number) {
  const { cell, columns, frames } = caoCao[kind];
  const index = kind === 'caoFlight' ? 1 + Math.min(frames - 2, Math.floor(clamp(progress) * (frames - 1)))
    : Math.min(frames - 1, Math.floor(clamp(progress) * frames));
  drawAtlasCell(ctx, image, index % columns * cell, Math.floor(index / columns) * cell, cell, cell,
    -size / 2, -size / 2, size, size);
}

/** Only crops existing transparent Studio art; no skill geometry or particle is painted here. */
export function drawHeroSkillFrame(ctx: CanvasRenderingContext2D, art: HeroSkillArt | undefined,
  style: HeroClipKey, phase: 'flight' | 'hit', progress: number, scale = 1, heightScale = 1,
  size?: Readonly<{ w: number; h: number }>) {
  const image = art?.[style];
  if (!image) return;
  const clip = heroSkillSequences[style];
  const flight = phase === 'flight';
  const count = flight ? clip.flightFrames : clip.hitFrames;
  const index = (flight ? 0 : clip.flightFrames) + Math.min(count - 1, Math.floor(clamp(progress) * count));
  const profile = style in HERO_SKILLS ? HERO_SKILLS[style as HeroAttackStyle] : undefined;
  const width = (size?.w ?? (flight ? profile?.flightWidth ?? 40 : clip.hitWidth)) * scale;
  const height = (size?.h ?? (flight ? profile?.flightHeight ?? width / scale : width / scale)) * scale * heightScale;
  if (width <= 0 || height <= 0) return;
  drawAtlasCell(ctx, image, (index % clip.columns) * clip.width, Math.floor(index / clip.columns) * clip.height,
    clip.width, clip.height, -width / 2, -height / 2, width, height);
}

/** The muzzle frame pivot matches the socket, not the midpoint of its forward flare. */
export function drawHeroSkillStage(ctx: CanvasRenderingContext2D, art: HeroSkillArt | undefined,
  style: HeroAttackStyle, phase: HeroSkillStage, progress: number, size: number) {
  const sheet = art?.[phase];
  if (!sheet) return;
  const { cell, frames, rows } = heroSkillLifecycle[phase];
  const index = Math.min(frames - 1, Math.floor(clamp(progress) * frames));
  drawAtlasCell(ctx, sheet, index * cell, rows.indexOf(style) * cell, cell, cell,
    -(phase === 'muzzle' ? 23 / 80 : .5) * size, -size / 2, size, size);
}

export function drawHeroParticle(ctx: CanvasRenderingContext2D, art: HeroSkillArt | undefined,
  style: HeroAttackStyle, progress: number, width: number, height: number) {
  const image = art?.particles;
  if (!image) return;
  const { rows, cell, frames } = heroSkillParticles;
  const row = rows.indexOf(style);
  const frame = Math.min(frames - 1, Math.floor(clamp(progress) * frames));
  drawAtlasCell(ctx, image, frame * cell, row * cell, cell, cell, -width / 2, -height / 2, width, height);
}

/** Scales to the specified visible footprint, not the transparent padding of the packed cell. */
export function drawEnhancedHeroFrame(ctx: CanvasRenderingContext2D, sheet: AtlasImage,
  style: EnhancedHeroStyle, phase: HeroSkillStage | 'flight' | 'hit', progress: number, w: number, h: number) {
  const { cell, frames } = heroSkillEnhanced;
  const { row, visible } = heroSkillEnhanced.styles[style].phases[phase];
  const width = w / Math.max(.28, visible[0]), height = h / Math.max(.28, visible[1]);
  const index = Math.min(frames - 1, Math.floor(clamp(progress) * frames));
  drawAtlasCell(ctx, sheet, index * cell, row * cell, cell, cell, -width / 2, -height / 2, width, height);
}

/** Full-size first contact even in crowds. Flame starts on the first landed (radial) frame. */
export function drawEnhancedHeroHit(ctx: CanvasRenderingContext2D, art: HeroSkillArt | undefined,
  style: HeroAttackStyle, p: number, detailed = true, scale = 1) {
  if (!art?.enhanced || !isEnhancedHeroStyle(style)) return false;
  const skill = HERO_SKILLS[style];
  const w = (skill.burstAlong ? skill.burstAlong * 2 : style === 'twin' ? 137 : 139) * scale;
  const h = (skill.burst ? skill.burst * 2 : style === 'twin' ? 121 : 117) * scale;
  ctx.globalAlpha = p < .55 ? 1 : (1 - p) / .45;
  drawEnhancedHeroFrame(ctx, art.enhanced, style, 'hit', style === 'flame' ? .25 + .75 * p : p, w, h);
  if (detailed && style === 'flame' && p < .16) {
    ctx.globalAlpha = .93 * (1 - p / .16);
    drawEnhancedHeroFrame(ctx, art.enhanced, style, 'muzzle', 0, 50, 48);
  }
  return true;
}
