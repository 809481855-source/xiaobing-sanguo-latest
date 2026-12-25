import { HERO_DISSOLVE_TIME, HERO_ENHANCED_TRAIL_TIME, HERO_ORBIT_TOUCH, HERO_SKILLS, HERO_SPLIT_SCALE,
  HERO_WAVE_TRAIL_TIME, heroOrbit, isEnhancedHeroStyle } from './combat/hero-skill-rules.ts';
import type { Direction, HeroSkillCue, HeroTrailSnapshot, Pos, Projectile } from './combat/model.ts';
import { heroCueLife } from './combat/hero-projectile.ts';
import type { HeroAttackStyle } from './combat/attack-style.ts';
import { drawCaoCaoVfx, drawLiuBeiCross, drawEnhancedHeroFrame, drawEnhancedHeroHit, drawHeroParticle, drawHeroSkillFrame, drawHeroSkillStage } from './hero-skill-sequence.ts';
import type { HeroSkillArt } from './hero-skill-sequence.ts';
import { drawHeroFlightLoop, drawHeroLoopTrail, hasHeroFlightLoop } from './hero-flight-fx.ts';
import type { HeroWavePose } from './hero-cast-fx.ts';
import { drawGuanYuFade, drawGuanYuFlight, drawGuanYuRelease, drawGuanYuTrail } from './guan-yu-normal-fx.ts';

type Context = CanvasRenderingContext2D;
const clamp = (p: number) => Math.max(0, Math.min(1, p));

function along(shot: Pos & Direction, travel: number, d: number): Pos {
  return { x: shot.x + shot.dirX * (d - travel), y: shot.y + shot.dirY * (d - travel) };
}

/** After exit, the last world-space samples stay behind; only their age increases. */
function trail(ctx: Context, shot: Pos & Direction, style: HeroAttackStyle, snapshot: HeroTrailSnapshot,
  alpha: number, art: HeroSkillArt, width: number, detailed: boolean, age = 0, orb?: number) {
  if (!art.particles || age >= HERO_WAVE_TRAIL_TIME || snapshot.speed <= 0) return;
  const travel = snapshot.traveled;
  const fadingDistance = snapshot.speed * HERO_WAVE_TRAIL_TIME;
  const spacing = orb === undefined ? (detailed ? 32 : 64) : 31;
  const bearing = Math.atan2(shot.dirY, shot.dirX);
  for (let d = Math.floor(travel / spacing) * spacing; d > 0; d -= spacing) {
    const p = (travel - d) / fadingDistance + age / HERO_WAVE_TRAIL_TIME;
    if (p >= 1) break;
    const center = along(shot, travel, d);
    const position = orb === undefined ? center : heroOrbit(center, d, orb);
    const shift = (Math.floor(d / spacing) % 2 ? 1 : -1) * p * (orb === undefined ? 20 : 10);
    ctx.save();
    ctx.globalAlpha = alpha * (1 - p) * (orb === undefined ? .88 : .66);
    ctx.translate(position.x - shot.dirY * shift, position.y + shot.dirX * shift);
    ctx.rotate(bearing);
    drawHeroParticle(ctx, art, style, p, width * (.86 + p * .2), width * .65);
    ctx.restore();
  }
}

export function drawLiveHeroWave(ctx: Context, shot: Projectile, alpha: number, pose: HeroWavePose | undefined,
  detailed: boolean, art: HeroSkillArt | undefined) {
  const wave = shot.heroWave!;
  const style = wave.style, rule = HERO_SKILLS[style];
  if (!art || rule.beam) return;
  if (wave.jadeStage && art.guanYuNormal) {
    drawGuanYuFlight(ctx, art.guanYuNormal, wave.jadeStage, pose ?? shot, shot.traveled ?? 0, shot.speed, alpha, detailed, shot);
    return;
  }
  const enhanced = art.enhanced && isEnhancedHeroStyle(style);
  const flight = art.flightLoops;
  if (!enhanced && !art[style] && !(flight && hasHeroFlightLoop(style)) && !(style === 'iron' && art.caoFlight) && !(style === 'twin' && art.liuBeiFlight)) return;
  const travel = shot.traveled ?? 0;
  const flightAge = shot.speed > 0 ? travel / shot.speed : 0;
  const phase = (flightAge * (enhanced ? 5.2 : 4.4)) % 1;
  const split = wave.variant === 'split';
  const visual = pose ?? shot;
  const bearing = Math.atan2(visual.dirY, visual.dirX);
  const wind = style === 'wind';
  const orbits = wind && !split;
  const key = wind && split && art.satellite ? 'satellite' : style;
  const scale = split ? HERO_SPLIT_SCALE : 1;
  if (wind && art.wake) {
    const length = Math.min(travel * .82, 116) * (split ? .7 : 1);
    if (length > 9) {
      const position = along(visual, travel, travel - length * .48);
      ctx.save(); ctx.translate(position.x, position.y); ctx.rotate(bearing); ctx.globalAlpha = alpha * .58;
      drawHeroSkillFrame(ctx, art, 'wake', 'flight', phase, 1, 1, { w: length, h: split ? 18 : 29 });
      ctx.restore();
    }
  }
  const trace = { speed: shot.speed, traveled: travel, split, ...(wave.spin && { spin: wave.spin }) };
  drawTrails(ctx, visual, style, trace, alpha, art, detailed || wind);
  const drawSatellite = (pos: Pos, i: number) => {
    ctx.save(); ctx.translate(pos.x, pos.y); ctx.globalAlpha = alpha;
    ctx.rotate(i * 2 * Math.PI / 3 + flightAge * 8.6);
    drawHeroSkillFrame(ctx, art, art.satellite ? 'satellite' : 'wind', 'flight', (phase + i / 3) % 1, 1, 1,
      { w: HERO_ORBIT_TOUCH * 2.9, h: HERO_ORBIT_TOUCH * 2.9 });
    ctx.restore();
  };
  const positions = orbits ? Array.from({ length: 3 }, (_, i) => heroOrbit(visual, travel, i)) : [];
  positions.forEach((pos, i) => { if (pos.y < visual.y) drawSatellite(pos, i); });
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(visual.x, visual.y);
  if (style === 'twin' && art.liuBeiFlight) {
    ctx.rotate(bearing);
    drawLiuBeiCross(ctx, art.liuBeiFlight, (flightAge / .36) % 1, 100);
  } else if (style === 'iron' && art.caoFlight) {
    ctx.rotate(bearing);
    drawCaoCaoVfx(ctx, art.caoFlight, 'caoFlight', (flightAge / .39) % 1, 150);
  } else if (flight && hasHeroFlightLoop(style)) drawHeroFlightLoop(ctx, flight, style, trace, bearing);
  else {
    ctx.rotate(wind ? flightAge * (split ? 8.6 : -5.8) : style === 'halberd' ? Math.sin(travel * .032) * .33 : bearing);
    if (art.enhanced && isEnhancedHeroStyle(style))
      drawEnhancedHeroFrame(ctx, art.enhanced, style, 'flight', phase, rule.along * 2, rule.across * 2);
    else drawHeroSkillFrame(ctx, art, key, 'flight', phase, scale, 1, { w: rule.flightWidth, h: rule.flightHeight });
  }
  ctx.restore();
  positions.forEach((pos, i) => { if (pos.y >= visual.y) drawSatellite(pos, i); });
}

function drawTrails(ctx: Context, shot: Pos & Direction, style: HeroAttackStyle, trace: HeroTrailSnapshot,
  alpha: number, art: HeroSkillArt, detailed: boolean, age = 0) {
  if (art.flightLoops && hasHeroFlightLoop(style)) {
    drawHeroLoopTrail(ctx, art.flightLoops, shot, style, trace, alpha, detailed, age);
    return;
  }
  const sheet = art.enhanced;
  if (sheet && isEnhancedHeroStyle(style)) {
    if (age >= HERO_ENHANCED_TRAIL_TIME || trace.speed <= 0) return;
    const spacing = detailed ? 38 : 64;
    const bearing = Math.atan2(shot.dirY, shot.dirX);
    for (let i = Math.floor(trace.traveled / spacing); i > 0; i--) {
      const d = i * spacing;
      const p = ((trace.traveled - d) / trace.speed + age) / HERO_ENHANCED_TRAIL_TIME;
      if (p >= 1) break;
      const center = along(shot, trace.traveled, d), side = i % 2 === 0 ? 1 : -1;
      const fade = alpha * (1 - p) ** 1.24;
      const bright = p < .38, w = (bright ? 82 : 54) * (1 - p * .41);
      const fragment = (offset: number, angle: number, op: number, phase: number, w: number, h: number) => {
        ctx.save();
        ctx.translate(center.x - shot.dirY * offset, center.y + shot.dirX * offset);
        ctx.rotate(angle);
        ctx.globalAlpha = op;
        drawEnhancedHeroFrame(ctx, sheet, style, 'dissolve', phase, w, h);
        ctx.restore();
      };
      fragment(side * p * 26, bearing + side * (.20 + p * .59), fade * (bright ? 1 : .9), p, w, w * .66);
      if (detailed && p > .16 && p < .76) fragment(-side * (14 + p * 20), bearing - side * .48, fade * .66,
        p + .14, 32 * (1 - p * .3), 20);
    }
    return;
  }
  trail(ctx, shot, style, trace, alpha, art, trace.split ? 27 : detailed ? 48 : 32, detailed, age);
  if (style === 'wind' && !trace.split) for (let i = 0; i < 3; i++)
    trail(ctx, shot, style, trace, alpha, art, 22, detailed, age, i);
}

export function drawHeroSkillCue(ctx: Context, art: HeroSkillArt | undefined, cue: HeroSkillCue, time: number) {
  const age = time - cue.at;
  const duration = heroCueLife(cue);
  if (!art || age < 0 || age >= duration) return;
  const p = age / duration;
  const angle = Math.atan2(cue.dirY, cue.dirX);
  if (art.guanYuNormal && cue.style === 'jade') {
    if (cue.kind === 'muzzle' && cue.jadeStage) return drawGuanYuRelease(ctx, art.guanYuNormal, cue.jadeStage, cue, p);
    if (cue.kind === 'dissolve' && cue.trail?.jadeStage) {
      const { traveled, speed, jadeStage } = cue.trail;
      drawGuanYuTrail(ctx, art.guanYuNormal, jadeStage, cue, traveled, speed, age, 1, false);
      if (cue.core && age < HERO_DISSOLVE_TIME) drawGuanYuFade(ctx, art.guanYuNormal, jadeStage, cue, age / HERO_DISSOLVE_TIME, traveled, speed);
      return;
    }
  }
  if (cue.kind === 'dissolve' && cue.trail) drawTrails(ctx, cue, cue.style, cue.trail, 1, art, cue.style === 'wind', age);
  const enhanced = art.enhanced && isEnhancedHeroStyle(cue.style);
  if (cue.kind === 'muzzle' && !enhanced && !art.muzzle) return;
  if (cue.kind === 'dissolve' && (!cue.core || age >= HERO_DISSOLVE_TIME || (!enhanced && !art.dissolve))) return;
  if ((cue.kind === 'beam' || cue.kind === 'burst' || cue.kind === 'chain') && !enhanced && !art[cue.style]) return;
  ctx.save();
  if (cue.kind === 'muzzle') {
    ctx.translate(cue.x, cue.y);
    ctx.rotate(angle);
    if (art.enhanced && isEnhancedHeroStyle(cue.style)) {
      ctx.globalAlpha = Math.min(1, (1 - p) * 2);
      drawEnhancedHeroFrame(ctx, art.enhanced, cue.style, 'muzzle', p, 58, 64);
    } else {
      ctx.globalAlpha = Math.min(1, (1 - p) * 2.45);
      drawHeroSkillStage(ctx, art, cue.style, 'muzzle', p, 65 + HERO_SKILLS[cue.style].across * .55);
    }
  } else if (cue.kind === 'dissolve') {
    const q = age / HERO_DISSOLVE_TIME;
    const size = (cue.style === 'thunder' ? 45 : cue.trail?.split ? 49 : 71) * (1 - q * .17);
    const draw = (pos: Pos, scale: number, opacity: number) => {
      ctx.save();
      ctx.translate(pos.x, pos.y);
      if (cue.style !== 'wind') ctx.rotate(angle);
      if (art.enhanced && isEnhancedHeroStyle(cue.style)) {
        ctx.globalAlpha = .85 * (1 - q);
        drawEnhancedHeroFrame(ctx, art.enhanced, cue.style, 'dissolve', q, 52, 44);
      } else {
        ctx.globalAlpha = opacity * (1 - q) ** 1.3;
        drawHeroSkillStage(ctx, art, cue.style, 'dissolve', q, size * scale);
      }
      ctx.restore();
    };
    draw(cue, 1, .83);
    if (cue.style === 'wind' && cue.trail && !cue.trail.split) for (let i = 0; i < 3; i++)
      draw(heroOrbit(cue, cue.trail.traveled, i), .47, .63);
  } else if (cue.kind === 'chain') {
    const elapsed = time - cue.startedAt;
    const alpha = clamp((cue.until - time) / .16);
    const drawLink = (from: Pos, to: Pos, index: number) => {
      const dx = to.x - from.x, dy = to.y - from.y;
      const length = Math.hypot(dx, dy);
      const phase = elapsed * 9 + index * .37;
      const frame = phase % 1;
      if (length > .01) {
        ctx.save();
        ctx.translate(from.x + dx / 2, from.y + dy / 2);
        ctx.rotate(Math.atan2(dy, dx));
        const height = index === 0 ? 46 : 32;
        ctx.globalAlpha = alpha * (index === 0 ? 1 : .83) * (.84 + .16 * Math.cos(phase * Math.PI) ** 2);
        drawHeroSkillFrame(ctx, art, 'thunder', 'flight', frame, 1, 1, { w: length, h: height });
        ctx.restore();
      }
    };
    let from: Pos = cue;
    for (const [index, to] of cue.nodes.entries()) {
      const dx = to.x - from.x, dy = to.y - from.y;
      // When a point-blank target projects behind the spear, leave it facing
      // forward and bend only the drawn first link to the real contact point.
      if (index === 0 && (dx || dy) && (dx * cue.dirX + dy * cue.dirY <= 0 || (cue.dirY < 0 && dy >= 0))) {
        const reach = Math.min(18, Math.max(7, Math.hypot(dx, dy) * .35));
        const bend = { x: from.x + (cue.dirX - .55 * cue.dirY) * reach,
          y: from.y + (cue.dirY + .55 * cue.dirX) * reach };
        drawLink(from, bend, index);
        from = bend;
      }
      drawLink(from, to, index);
      from = to;
    }
    // The reviewed muzzle sprites remain active between damage pulses, even if
    // the previous target fell and the next pulse has nobody to connect to yet.
    ctx.translate(cue.x, cue.y);
    ctx.rotate(angle);
    ctx.globalAlpha = alpha * .88;
    drawHeroSkillStage(ctx, art, 'thunder', 'muzzle', (elapsed * 7) % 1, 47);
  } else if (cue.kind === 'beam') {
    ctx.translate(cue.x + cue.dirX * cue.length / 2, cue.y + cue.dirY * cue.length / 2);
    ctx.rotate(Math.atan2(cue.dirY, cue.dirX));
    const w = cue.length * 1.035, h = HERO_SKILLS.thunder.across * 2.7;
    ctx.globalAlpha = clamp((1 - p) * 1.55) * (.87 + .13 * Math.cos(p * 7 * Math.PI) ** 2);
    drawHeroSkillFrame(ctx, art, 'thunder', 'flight', p ** .78, 1, 1, { w, h });
    // An authored alternate branch flickers along the same endpoints. It cannot add a hit or projectile.
    if (p > .17 && p < .72) {
      ctx.globalAlpha = .31 * Math.sin((p - .17) / .55 * Math.PI) ** 2;
      drawHeroSkillFrame(ctx, art, 'thunder', 'flight', (p + .38) % 1, 1, 1, { w, h: h * 1.14 });
    }
  } else {
    ctx.translate(cue.x, cue.y);
    if (!drawEnhancedHeroHit(ctx, art, cue.style, p)) {
      ctx.globalAlpha = p < .61 ? 1 : (1 - p) / .39;
      // The opaque part of the source occupies about 76% of the cell. Use the same radius as area damage.
      const width = cue.radius * (2 / .76);
      drawHeroSkillFrame(ctx, art, cue.style, 'hit', p, 1, 1, { w: width, h: width });
    }
  }
  ctx.restore();
}
