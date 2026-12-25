import type { HeroAttackStyle } from './combat/attack-style.ts';
import type { Direction, HeroTrailSnapshot, Pos } from './combat/model.ts';
import { HERO_ENHANCED_TRAIL_TIME, HERO_SKILLS, HERO_SPLIT_SCALE } from './combat/hero-skill-rules.ts';
import { heroSkillFlightLoops } from './hero-skill-sequence.ts';
import { drawAtlasCell } from './trimmed-atlas.ts';
import type { AtlasImage } from './trimmed-atlas.ts';

const TAU = 2 * Math.PI;
const wrap = (p: number) => p - Math.floor(p);
const clamp = (p: number) => Math.min(1, Math.max(0, p));

type FlightMotion = Readonly<{ loop: number; rotation?: number; squash?: number; w?: number; h?: number }>;
type LoopStyle = keyof typeof heroSkillFlightLoops.styles;
// Directional blades keep their bearing. Signed spin is only for sprites authored around a stable center.
const MOTION: Record<LoopStyle, FlightMotion> = {
  shadow: { loop: .43, rotation: -.35, squash: .89, h: 90 * 1.12 },
  halberd: { loop: .36, rotation: .22, squash: .79, w: 126 * .87, h: 107 * 1.02 },
  flame: { loop: .40 },
  twin: { loop: .36 },
  iron: { loop: .39 },
  jade: { loop: .36, w: 82, h: 106 },
  petal: { loop: .38, rotation: -.48, squash: .91, w: 78, h: 70 },
};

export function hasHeroFlightLoop(style: HeroAttackStyle): style is LoopStyle {
  return Object.prototype.hasOwnProperty.call(MOTION, style);
}

function rotation(style: LoopStyle, trace: HeroTrailSnapshot, bearing: number, age: number) {
  const { rotation: period } = MOTION[style];
  return period ? (trace.spin?.bearing ?? bearing) + (age + (trace.spin?.age ?? 0)) * TAU / period : bearing;
}

function stamp(ctx: CanvasRenderingContext2D, sheet: AtlasImage, style: LoopStyle, phase: 'flight' | 'tail',
  progress: number, w: number, h: number) {
  const { cell, columns } = heroSkillFlightLoops;
  const { row, frames, visible } = heroSkillFlightLoops.styles[style].phases[phase];
  const i = Math.min(frames - 1, Math.floor(clamp(progress) * frames));
  const width = w / Math.max(.28, visible[0]), height = h / Math.max(.28, visible[1]);
  drawAtlasCell(ctx, sheet, i % columns * cell, (row + Math.floor(i / columns)) * cell, cell, cell,
    -width / 2, -height / 2, width, height);
}

/** Advance by time in flight; no looping wall clock that keeps playing when combat freezes. */
export function drawHeroFlightLoop(ctx: CanvasRenderingContext2D, sheet: AtlasImage,
  style: LoopStyle, trace: HeroTrailSnapshot, bearing: number) {
  const flightAge = trace.speed > 0 ? trace.traveled / trace.speed : 0;
  const motion = MOTION[style], rule = HERO_SKILLS[style];
  const scale = trace.split ? HERO_SPLIT_SCALE : 1;
  if (motion.squash) ctx.scale(1, motion.squash); // Ground-plane foreshortening, not a tilted billboard.
  ctx.rotate(rotation(style, trace, bearing, flightAge));
  stamp(ctx, sheet, style, 'flight', wrap((flightAge + (trace.spin?.age ?? 0)) / motion.loop),
    (motion.w ?? rule.along * 2) * scale, (motion.h ?? rule.across * 2) * scale);
}

/** Emission follows the old path. Once dropped, a fragment only drifts locally and fades. */
export function drawHeroLoopTrail(ctx: CanvasRenderingContext2D, sheet: AtlasImage,
  shot: Pos & Direction, style: LoopStyle, trace: HeroTrailSnapshot, alpha: number, detailed: boolean, age: number) {
  if (age >= HERO_ENHANCED_TRAIL_TIME || trace.speed <= 0) return;
  const spin = MOTION[style].rotation !== undefined, sc = trace.split ? .6 : 1;
  const spacing = (detailed ? 36 : 58) * (trace.split ? .82 : 1);
  const bearing = Math.atan2(shot.dirY, shot.dirX);
  for (let i = Math.floor(trace.traveled / spacing); i > 0; i--) {
    const d = spacing * i, emission = d / trace.speed;
    const p = ((trace.traveled - d) / trace.speed + age) / HERO_ENHANCED_TRAIL_TIME;
    if (p >= 1) break;
    const x = shot.x + shot.dirX * (d - trace.traveled), y = shot.y + shot.dirY * (d - trace.traveled);
    const side = i % 2 === 0 ? -1 : 1, angle = rotation(style, trace, bearing, emission);
    const drift = (10 + p * 24) * sc;
    const normalX = -shot.dirY, normalY = shot.dirX;
    const px = x + drift * (spin ? Math.cos(angle + side * .88) : side * normalX);
    const py = y + drift * (spin ? Math.sin(angle + side * .88) : side * normalY);
    const opacity = alpha * (1 - p) ** 1.2;
    const w = (p < .34 ? 64 : 48) * (1 - p * .46) * sc;
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(spin ? angle + p * .42 : bearing + side * (.26 + p * .38));
    ctx.globalAlpha = opacity * .95;
    stamp(ctx, sheet, style, 'tail', p, w, w * .64);
    ctx.restore();
    // Reduce ornament density first under load. The core uses the same cycle in both budgets.
    if (detailed && p > .14 && p < .76) {
      const spread = -side * (22 + p * 24) * sc;
      ctx.save();
      ctx.translate(x + normalX * spread, y + normalY * spread);
      ctx.rotate(bearing - side * .69);
      ctx.globalAlpha = opacity * .62;
      stamp(ctx, sheet, style, 'tail', p + .19, 26 * sc, 16 * sc);
      ctx.restore();
    }
  }
}
