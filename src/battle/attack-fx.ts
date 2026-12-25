import type { Team } from './art.ts';
import { attackStyle, COMMAND_FX_TIME, isHeroAttackStyle, SWING_FX_TIME } from './combat/attack-style.ts';
import { HIT_TIME } from './combat/config.ts';
import type { Impact, Projectile, Soldier, Swing } from './combat/simulation.ts';
import type { Pos } from './combat/model.ts';
import { HERO_SKILLS } from './combat/hero-skill-rules.ts';
import { drawLiveHeroWave } from './hero-skill-fx.ts';
import { drawHeroSkillFrame } from './hero-skill-sequence.ts';
import type { HeroSkillArt } from './hero-skill-sequence.ts';
import { heroWavePose } from './hero-cast-fx.ts';
import { heroChargeVisualSocket } from './combat/hero-skill-origin.ts';
import { drawSkillBurst, isSkillImpact } from './skill-impact-fx.ts';
import { drawCannonball, drawShellImpact } from './cannon-fx.ts';

type Context = CanvasRenderingContext2D;
type Palette = Readonly<{ shade: string; glow: string; core: string }>;
const TROOP_COLORS: Record<Team, Palette> = {
  ally: { shade: '#937047', glow: '#f8cf6c', core: '#fff5cb' },
  enemy: { shade: '#91492f', glow: '#e6a46f', core: '#ffefd0' },
};
const COMMAND_COLORS: Record<Team, Palette> = {
  ally: { shade: '#4a752c', glow: '#c1ed67', core: '#fcffb9' },
  enemy: { shade: '#7d303b', glow: '#ff8e68', core: '#ffebba' },
};
const TAU = Math.PI * 2;
const clamp = (n: number) => Math.max(0, Math.min(1, n));

function ring(ctx: Context, x: number, y: number, rx: number, ry: number, stroke: string, width: number) {
  ctx.strokeStyle = stroke;
  ctx.lineWidth = width;
  ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, TAU); ctx.stroke();
}

function dot(ctx: Context, x: number, y: number, radius: number, color: string) {
  ctx.fillStyle = color;
  ctx.beginPath(); ctx.arc(x, y, radius, 0, TAU); ctx.fill();
}

function diamond(ctx: Context, x: number, y: number, w: number, h: number) {
  ctx.moveTo(x - w, y); ctx.lineTo(x, y - h); ctx.lineTo(x + w, y); ctx.lineTo(x, y + h); ctx.closePath();
}

// x is the leading edge. A narrow bright edge and a trailing curved belly stay readable over bright terrain.
function crescent(ctx: Context, x: number, h: number, bend: number, thickness: number, color: Palette) {
  const tail = x - bend;
  const gradient = ctx.createLinearGradient(tail - thickness, 0, x, 0);
  gradient.addColorStop(0, color.shade);
  gradient.addColorStop(.64, color.glow);
  gradient.addColorStop(1, color.core);
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.moveTo(tail, -h);
  ctx.bezierCurveTo(x + bend * .30, -h * .69, x + bend * .30, h * .69, tail, h);
  ctx.bezierCurveTo(x - thickness, h * .38, x - thickness, -h * .38, tail, -h);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = color.core;
  ctx.lineWidth = Math.min(3.5, thickness * .23);
  ctx.beginPath();
  ctx.moveTo(tail + bend * .49, -h * .82);
  ctx.bezierCurveTo(x + bend * .18, -h * .50, x + bend * .18, h * .50, tail + bend * .49, h * .82);
  ctx.stroke();
}

function sparks(ctx: Context, count: number, phase: number, travel: number, length: number, color: Palette) {
  ctx.beginPath();
  for (let i = 0; i < count; i++) {
    const a = phase + i * 2.39996;
    const d = travel * (.62 + (i % 4) * .14);
    const x = Math.cos(a), y = Math.sin(a);
    ctx.moveTo(x * d, y * d);
    ctx.lineTo(x * (d + length + i % 3), y * (d + length + i % 3));
  }
  ctx.strokeStyle = color.glow; ctx.lineWidth = 4; ctx.stroke();
  ctx.strokeStyle = color.core; ctx.lineWidth = 1.45; ctx.stroke();
}

export function drawAttackCharge(ctx: Context, unit: Soldier, time: number, layer: 'behind' | 'front',
  origin: Pos = unit, art?: HeroSkillArt) {
  if (!unit.hero || !unit.hp || unit.swingAt === undefined || time < unit.strikeUntil) return;
  const style = attackStyle(unit.troop, unit.hero);
  if (!isHeroAttackStyle(style) || !art?.[style]) return;
  const duration = HERO_SKILLS[style].windup ?? unit.stats.windup;
  const p = clamp(1 - (unit.swingAt - time) / duration);
  const socket = heroChargeVisualSocket({ hero: unit.hero, x: origin.x, y: origin.y,
    dirX: unit.aimX, dirY: unit.aimY, targetDistance: Infinity }, .68);
  // All charge art must be composited over the caster, regardless of facing.
  if (layer !== 'front') return;
  ctx.save();
  ctx.globalAlpha = .24 + p * .52;
  ctx.translate(socket.x + socket.dirX * 11, socket.y + socket.dirY * 11);
  ctx.rotate(Math.atan2(socket.dirY, socket.dirX));
  if (style === 'petal' && art['petal-charge'])
    drawHeroSkillFrame(ctx, art, 'petal-charge', 'flight', p, 1, 1, { w: 88, h: 82 });
  else drawHeroSkillFrame(ctx, art, style, 'flight', p * .7, .28 + p * .28);
  ctx.restore();
}

export function drawSwing(ctx: Context, swing: Swing, time: number, art?: HeroSkillArt) {
  const p = (time - swing.at) / (swing.general ? SWING_FX_TIME : .20);
  if (p < 0 || p >= 1) return;
  const { style, general, team } = swing;
  const ease = 1 - (1 - p) ** 3;
  const fade = (1 - p) ** .95;
  ctx.save();
  ctx.translate(swing.x, swing.y);
  ctx.rotate(Math.atan2(swing.dirY, swing.dirX));
  ctx.globalAlpha = fade;
  if (general && isHeroAttackStyle(style)) {
    drawHeroSkillFrame(ctx, art, style, 'flight', p);
  } else if (!general) {
    const color = TROOP_COLORS[team];
    if (style === 'lancer' || style === 'cavalry') {
      const tip = (style === 'lancer' ? 28 : 23) + ease * 28;
      ctx.fillStyle = color.glow;
      ctx.beginPath(); diamond(ctx, tip * .61, 0, tip * .55, style === 'lancer' ? 6 : 10); ctx.fill();
      ctx.fillStyle = color.core;
      ctx.beginPath(); diamond(ctx, tip * .72, 0, tip * .41, style === 'lancer' ? 2.3 : 4); ctx.fill();
      if (style === 'cavalry') {
        ctx.globalAlpha = fade * .66;
        crescent(ctx, tip * .76, 14 + ease * 8, 19, 8, color);
      }
    } else {
      ctx.rotate(.24 - ease * .56);
      crescent(ctx, 23 + ease * 15, 17 + ease * 9, 21, 8, color);
    }
  }
  ctx.restore();
}

export function drawProjectile(ctx: Context, shot: Projectile, alpha: number, pose = heroWavePose(shot), detailed = true, art?: HeroSkillArt) {
  if (alpha <= 0) return;
  if (shot.kind === 'shell') return drawCannonball(ctx, shot, alpha);
  if (shot.heroWave) return drawLiveHeroWave(ctx, shot, alpha, pose, detailed, art);
  const travel = shot.traveled ?? 0;
  const color = TROOP_COLORS[shot.team];
  if (shot.kind === 'wave' && (!isHeroAttackStyle(shot.style) || !art?.[shot.style])) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  const { x, y, dirX, dirY } = pose ?? shot;
  ctx.translate(x, y);
  ctx.rotate(Math.atan2(dirY, dirX));
  ctx.lineCap = 'round';
  if (shot.kind === 'wave') {
    if (isHeroAttackStyle(shot.style)) {
      const age = travel / shot.speed;
      // Grow into the strong silhouette once, then shuttle through the fuller frames.
      const loop = ((Math.max(0, age - .25) * 4) % 2);
      const progress = age < .25 ? age / .25 : 1 - Math.min(loop, 2 - loop) * .5;
      const growth = (.68 + .32 * clamp(travel / 54)) * (detailed ? 1 : .92);
      drawHeroSkillFrame(ctx, art, shot.style, 'flight', progress, growth);
    }
  } else {
    const tail = Math.min(29, travel);
    if (tail > 0) {
      const trail = ctx.createLinearGradient(-tail, 0, 0, 0);
      trail.addColorStop(0, 'rgba(0,0,0,0)'); trail.addColorStop(.65, color.shade); trail.addColorStop(1, color.glow);
      ctx.strokeStyle = trail; ctx.lineWidth = 3.6;
      ctx.beginPath(); ctx.moveTo(-tail, 0); ctx.lineTo(0, 0); ctx.stroke();
    }
    ctx.fillStyle = color.core;
    ctx.beginPath(); diamond(ctx, 0, 0, 7, 3.7); ctx.fill();
  }
  ctx.restore();
}

export function drawImpactFx(ctx: Context, hit: Impact, time: number, detailed = true, art?: HeroSkillArt) {
  if (hit.kind === 'shell') return drawShellImpact(ctx, hit, time, detailed);
  const p = (time - hit.at) / HIT_TIME;
  if (p < 0 || p >= 1) return;
  if (isSkillImpact(hit)) return drawSkillBurst(ctx, hit, time, detailed, art);
  const color = TROOP_COLORS[hit.team];
  const rise = 1 - (1 - p) ** 2;
  const radius = 5 + rise * 14;
  ctx.save(); ctx.translate(hit.x, hit.y);
  if (p < .48) {
    ctx.globalAlpha = (.48 - p) * .80;
    dot(ctx, 0, 0, radius * .70, color.glow);
  }
  ctx.globalAlpha = (1 - p) ** 1.5;
  sparks(ctx, 3, hit.at * 7, rise * 18, 4, color);
  ctx.restore();
}

export function drawCommandFx(ctx: Context, team: Team, x: number, y: number, age: number) {
  const p = age / COMMAND_FX_TIME;
  if (p < 0 || p >= 1) return;
  const color = COMMAND_COLORS[team];
  const radius = 28 + (1 - (1 - p) ** 2) * 75;
  ctx.save(); ctx.translate(x, y);
  ctx.globalAlpha = (1 - p) * .72;
  ring(ctx, 0, 0, radius, radius * .35, color.glow, 4);
  ring(ctx, 0, 0, radius * .84, radius * .29, color.core, 2);
  ctx.fillStyle = color.core;
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = p * 2 + i * TAU / 6;
    diamond(ctx, Math.cos(a) * radius, Math.sin(a) * radius * .35 - p * 20, 5, 7);
  }
  ctx.fill(); ctx.restore();
}
