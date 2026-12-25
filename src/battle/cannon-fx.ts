import type { Team } from './catalog.ts';
import { COMBAT_STEP, MUZZLE_FLASH_TIME, MUZZLE_SMOKE_TIME, SHELL_IMPACT_TIME } from './combat/config.ts';
import type { ShellTint } from './combat/config.ts';
import type { Cart, Direction, Impact, Projectile, ShellMiss } from './combat/model.ts';
import { sampleShellArc } from './combat/shell-arc.ts';

type ShellEffect = Impact | ShellMiss;

type Context = CanvasRenderingContext2D;
const PI = Math.PI;
const TAU = PI * 2;
const clamp = (n: number) => Math.max(0, Math.min(1, n));
const easeOut = (n: number) => 1 - (1 - clamp(n)) ** 3;
const fade = (age: number, life: number, power = 1) => (1 - clamp(age / life)) ** power;
const palette = {
  ember: {
    dark: '#7a281a', flame: '#ff7625', edge: '#ffbe3f', core: '#fff6bd', metal: '#342924',
    smoke: '#62402e', haze: '#986247', ash: '#bb9a74', clearWake: 'rgba(72,45,36,0)', clearGlow: 'rgba(255,115,35,0)',
  },
  green: {
    dark: '#594026', flame: '#eb941f', edge: '#d4ed67', core: '#ffffc6', metal: '#342924',
    smoke: '#4c5138', haze: '#858354', ash: '#bb9a74', clearWake: 'rgba(72,45,36,0)', clearGlow: 'rgba(255,115,35,0)',
  },
  blue: {
    dark: '#173d80', flame: '#287dff', edge: '#5bd6ff', core: '#e0f8ff', metal: '#172f53',
    smoke: '#35485f', haze: '#547692', ash: '#91a8bc', clearWake: 'rgba(22,47,84,0)', clearGlow: 'rgba(40,125,255,0)',
  },
};
type Palette = typeof palette[ShellTint];
const tintFor = (team: Team, shellTint?: ShellTint): ShellTint => shellTint ?? (team === 'ally' ? 'ember' : 'green');

export function shellDirection(hit: Pick<ShellEffect, 'direction' | 'team'>): Direction {
  return hit.direction ?? { dirX: 0, dirY: hit.team === 'ally' ? -1 : 1 };
}

function dot(ctx: Context, x: number, y: number, r: number, color: string, opacity: number) {
  ctx.globalAlpha = opacity;
  ctx.fillStyle = color;
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
}

function stroke(ctx: Context, color: string, width: number, opacity: number) {
  ctx.globalAlpha = opacity;
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}

function light(ctx: Context, x: number, y: number, r: number, p: Palette, alpha: number) {
  const glow = ctx.createRadialGradient?.(x, y, r * .07, x, y, r);
  if (!glow || typeof glow.addColorStop !== 'function') {
    dot(ctx, x, y, r * .73, p.edge, alpha * .25);
    return;
  }
  glow.addColorStop(0, p.core); glow.addColorStop(.32, p.edge);
  glow.addColorStop(.56, p.flame); glow.addColorStop(1, p.clearGlow);
  ctx.globalAlpha = alpha;
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
}

function trail(ctx: Context, start: number, end: number, half: number, tip: number) {
  ctx.beginPath();
  ctx.moveTo(start, 0);
  ctx.bezierCurveTo(start * .55, -half * .48, end * .25, -half, end, -tip);
  ctx.quadraticCurveTo(end + tip, 0, end, tip);
  ctx.bezierCurveTo(end * .4, half * .86, start * .53, half * .38, start, 0);
  ctx.closePath(); ctx.fill();
}

/** Taper three bands around the sampled path without drawing behind the muzzle. */
function drawArcWake(ctx: Context, shot: Projectile, p: Palette, alpha: number) {
  const { arc, tick } = shot.flight!;
  if (tick === 0) return;
  const end = tick / arc.ticks;
  const span = Math.min(end, 119 / (shot.speed * arc.ticks * COMBAT_STEP));
  const start = sampleShellArc(arc, end - span);
  const wake = ctx.createLinearGradient(start.x, start.y, shot.x, shot.y);
  wake.addColorStop(0, p.clearWake); wake.addColorStop(.45, p.dark);
  wake.addColorStop(.82, p.flame); wake.addColorStop(1, p.edge);
  const samples = 8;
  for (const [width, length, color, opacity] of [[13, 1, wake, .78], [7, .66, p.edge, .89], [2.8, .42, p.core, .95]] as const) {
    const points = Array.from({ length: samples + 1 }, (_, i) => sampleShellArc(arc, end - span * length * (1 - i / samples)));
    ctx.beginPath(); ctx.moveTo(points[0].x, points[0].y);
    for (const side of [1, -1]) for (let j = 0; j <= samples; j++) {
      const i = side > 0 ? j : samples - j;
      const { x, y, dirX, dirY } = points[i];
      const u = i / samples;
      const offset = side * width * u * (.54 + .65 * Math.sin(u * PI));
      ctx.lineTo(x - dirY * offset, y + dirX * offset);
    }
    ctx.closePath(); ctx.fillStyle = color; ctx.globalAlpha = alpha * opacity; ctx.fill();
  }
  for (let i = 0; i < 5; i++) {
    const distance = shot.traveled ?? 0;
    const r = (distance + i * 19) % 99;
    const back = r / (shot.speed * arc.ticks * COMBAT_STEP);
    if (back > span) continue;
    const { x, y, dirX, dirY } = sampleShellArc(arc, end - back);
    const offset = Math.sin(i * 3.3 + distance * .04) * (4 + r * .1);
    dot(ctx, x - dirY * offset, y + dirX * offset, 1.5 + i % 3 * .5,
      i % 2 ? p.edge : p.core, alpha * fade(r, 104, 1.3) * .83);
  }
}

/** Keep a dense iron ball at the front and clip its wake to the distance actually flown. */
export function drawCannonball(ctx: Context, shot: Projectile, alpha: number) {
  if (shot.kind !== 'shell' || alpha <= 0) return;
  const p = palette[tintFor(shot.team, shot.shellTint)];
  const distance = shot.traveled ?? 0;
  const tail = Math.min(distance, 119);
  ctx.save();
  if (shot.flight) drawArcWake(ctx, shot, p, alpha);
  ctx.translate(shot.x, shot.y); ctx.rotate(Math.atan2(shot.dirY, shot.dirX));
  if (!shot.flight && tail > 0) {
    const wake = ctx.createLinearGradient(-tail, 0, 2, 0);
    wake.addColorStop(0, p.clearWake); wake.addColorStop(.45, p.dark); wake.addColorStop(.82, p.flame); wake.addColorStop(1, p.edge);
    ctx.globalAlpha = alpha * .78; ctx.fillStyle = wake;
    trail(ctx, -tail, -1, 15, 8);
    ctx.globalAlpha = alpha * .89; ctx.fillStyle = p.edge;
    trail(ctx, -tail * .66, 0, 8, 4);
    ctx.fillStyle = p.core;
    trail(ctx, -tail * .42, 1, 3.6, 2.3);
    for (let i = 0; i < 5; i++) {
      const r = (distance + i * 19) % 99;
      if (r > tail) continue;
      const x = -r, y = Math.sin(i * 3.3 + distance * .04) * (4 + r * .10);
      dot(ctx, x, y, 1.5 + i % 3 * .5, i % 2 ? p.edge : p.core, alpha * fade(r, 104, 1.3) * .83);
    }
  }
  light(ctx, 0, 0, 22, p, alpha * .66);
  dot(ctx, 0, 0, 12, p.edge, alpha);
  dot(ctx, 0, 0, 9.1, p.metal, alpha);
  dot(ctx, 4, -3, 4.5, p.flame, alpha);
  dot(ctx, 6, -4, 2.3, p.core, alpha);
  ctx.restore();
}

function petalFlame(ctx: Context, reach: number, width: number) {
  ctx.beginPath();
  ctx.moveTo(-10, 0);
  ctx.bezierCurveTo(-8, -width * .47, 9, -width, reach * .36, -width * .65);
  ctx.lineTo(reach * .57, -width * .91);
  ctx.quadraticCurveTo(reach * .61, -width * .60, reach * .69, -width * .39);
  ctx.lineTo(reach, 0);
  ctx.lineTo(reach * .61, width * .23);
  ctx.lineTo(reach * .49, width * .73);
  ctx.quadraticCurveTo(7, width * .92, -10, 0);
  ctx.closePath(); ctx.fill();
}

export function drawCannonMuzzle(ctx: Context, cart: Cart, time: number, charging: boolean) {
  const cannon = cart.cannon;
  if (!cannon) return;
  if (charging && cannon.aim && cart.hp) {
    const charge = clamp(1 - (cannon.aim.fireAt - time) / cannon.stats.windup);
    const { x, y, shellTint } = cannon.stats.muzzles[cannon.muzzleIndex];
    const p = palette[tintFor(cart.team, shellTint)];
    ctx.save();
    ctx.beginPath(); ctx.ellipse(x, y, 29 - 15 * charge, 23 - 11 * charge, 0, 0, TAU);
    stroke(ctx, p.edge, 2.5, .31 + charge * .52);
    light(ctx, x, y, 12 + charge * 11, p, .25 + charge * .47);
    ctx.restore();
  }
  const flash = cannon.flash;
  if (!flash) return;
  const age = time - flash.at;
  if (age < 0 || age >= MUZZLE_SMOKE_TIME) return;
  const p = palette[tintFor(cart.team, flash.shellTint)];
  const roll = easeOut(age / MUZZLE_SMOKE_TIME);
  ctx.save(); ctx.translate(flash.x, flash.y); ctx.rotate(Math.atan2(flash.dirY, flash.dirX));
  ctx.lineCap = 'round';
  for (let i = 0; i < 6; i++) {
    const wing = (i % 2 ? -1 : 1) * (7 + i * 2.6 + roll * (10 + i * 3));
    const x = (8 + i * 9) * roll;
    dot(ctx, x, wing, 7.6 + roll * (7 + i * 1.9), i % 2 ? p.haze : p.smoke,
      fade(age, MUZZLE_SMOKE_TIME, 1.45) * (.23 + roll * .23));
  }
  const shock = easeOut(age / MUZZLE_FLASH_TIME);
  if (age < MUZZLE_FLASH_TIME) {
    ctx.beginPath(); ctx.ellipse(11 + 49 * shock, 0, 6 + 11 * shock, 17 + 32 * shock, 0, 0, TAU);
    stroke(ctx, p.edge, 4.6, fade(age, MUZZLE_FLASH_TIME, 1.7) * .69);
    stroke(ctx, p.core, 1.55, fade(age, .13, 1.55));
  }
  if (age < .14) {
    const heat = fade(age, .14, 1.6);
    light(ctx, 9, 0, 56, p, .72 * heat);
    ctx.globalAlpha = heat * .87; ctx.fillStyle = p.flame; petalFlame(ctx, 84 + shock * 24, 28);
    ctx.globalAlpha = heat; ctx.fillStyle = p.edge; petalFlame(ctx, 65 + shock * 17, 20);
    ctx.fillStyle = p.core; petalFlame(ctx, 53 + shock * 13, 11);
  }
  ctx.beginPath();
  for (let i = -4; i <= 4; i++) {
    const y = i * (3.9 + shock * 9.2);
    const x = 14 + shock * (54 + (i * i % 5) * 8);
    ctx.moveTo(x - 4, y * .9); ctx.lineTo(x + 8 - Math.abs(i), y);
  }
  stroke(ctx, p.flame, 4.3, fade(age, .26, 1.8));
  stroke(ctx, p.core, 1.65, fade(age, .22, 1.5));
  ctx.restore();
}

const HALO_TIME = .48;
const haloColors = {
  ember: ['255,238,59', '255,234,62', '255,247,92', '255,238,54', '255,227,43'],
  green: ['133,218,45', '142,225,49', '198,253,89', '159,235,52', '113,205,40'],
  blue: ['56,159,255', '65,178,255', '115,219,255', '75,187,255', '52,147,255'],
} as const satisfies Record<ShellTint, readonly [string, string, string, string, string]>;

/** An expanding, feathered circle using the tint of the shell that landed. */
export function drawShellGround(ctx: Context, hit: ShellEffect, time: number, footprint = 1, detailed = true) {
  if (hit.kind !== 'shell') return;
  const age = time - hit.at;
  if (age < 0 || age >= HALO_TIME) return;
  const size = 'target' in hit && hit.target === 'cart' ? 1.12 : 1;
  const radius = (35 + 144 * easeOut(age / HALO_TIME)) * size * footprint;
  const x = hit.x, y = hit.groundY ?? hit.y + 20;
  if (!detailed) {
    ctx.save();
    ctx.beginPath(); ctx.arc(x, y, radius * .79, 0, TAU);
    stroke(ctx, palette[tintFor(hit.team, hit.shellTint)].edge, 3, fade(age, HALO_TIME, 1.3) * .64);
    ctx.restore();
    return;
  }
  const glow = ctx.createRadialGradient?.(x, y, 0, x, y, radius);
  if (!glow || typeof glow.addColorStop !== 'function') return;
  const [inner, light, peak, band, edge] = haloColors[tintFor(hit.team, hit.shellTint)];
  glow.addColorStop(0, `rgba(${inner},0)`);
  glow.addColorStop(.40, `rgba(${inner},0)`);
  glow.addColorStop(.60, `rgba(${light},.22)`);
  glow.addColorStop(.76, `rgba(${peak},.96)`);
  glow.addColorStop(.84, `rgba(${band},.77)`);
  glow.addColorStop(.94, `rgba(${edge},.23)`);
  glow.addColorStop(1, `rgba(${edge},0)`);

  ctx.save();
  ctx.globalAlpha = fade(age, HALO_TIME, 1.16);
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(x, y, radius, 0, TAU); ctx.fill();
  ctx.restore();
}

// Readable cloud silhouette: a hot scalloped rim in the first frames, then wind-lifted smoke.
function billow(ctx: Context, x: number, y: number, r: number, seed: number) {
  ctx.beginPath();
  for (let i = 0; i < 7; i++) {
    const angle = i * TAU / 7 + seed;
    const offset = r * (.44 + (i * 7 % 4) * .09);
    const lobe = r * (.46 + (i * 2 % 5) * .052);
    const bx = x + Math.cos(angle) * offset, by = y + Math.sin(angle) * offset * .89;
    ctx.moveTo(bx + lobe, by); ctx.arc(bx, by, lobe, 0, TAU);
  }
  ctx.fill();
}

function ejecta(ctx: Context, p: Palette, x: number, y: number, radius: number, angle: number, age: number) {
  const burst = fade(age, .18, .95);
  const sweep = easeOut(age / .17);
  ctx.save(); ctx.translate(x, y); ctx.rotate(angle);
  for (let i = -2; i <= 2; i++) {
    const angle = i * .57 + (i % 2 ? .14 : -.08);
    const start = radius * .46, tip = radius * (1.37 + sweep * .64 - Math.abs(i) * .075);
    const width = (6.8 - Math.abs(i) * 1.25) * burst;
    ctx.save(); ctx.rotate(angle);
    ctx.fillStyle = p.flame; ctx.globalAlpha = burst * .82;
    ctx.beginPath(); ctx.moveTo(start, -width - 1);
    ctx.quadraticCurveTo(tip * .61, -width * 2.0, tip, -width * .17);
    ctx.quadraticCurveTo(tip * .75, width * .12, start, width + 2); ctx.closePath(); ctx.fill();
    ctx.fillStyle = p.core; ctx.globalAlpha = burst * .93;
    ctx.beginPath(); ctx.moveTo(start, -width * .22); ctx.lineTo(tip * .85, -width * .31);
    ctx.lineTo(tip * .60, width * .49); ctx.lineTo(start, width * .55); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

export function drawShellImpact(ctx: Context, hit: ShellEffect, time: number, detailed = true) {
  if (hit.kind !== 'shell') return;
  const age = time - hit.at;
  if (age < 0 || age >= SHELL_IMPACT_TIME) return;
  const p = palette[tintFor(hit.team, hit.shellTint)];
  const { dirX, dirY } = shellDirection(hit);
  const size = 'target' in hit && hit.target === 'cart' ? 1.19 : 1;
  const seed = hit.at * 1.2 + hit.x * .021;
  const expansion = easeOut(age / .26);
  const rise = easeOut(age / SHELL_IMPACT_TIME);
  const radius = (18 + expansion * 49) * size;
  ctx.save(); ctx.translate(hit.x, hit.y);
  if (!detailed) {
    // Retain the local impact flash and one smoke shape; ground marks are drawn separately.
    if (age < .29) dot(ctx, dirX * 10, -8, radius, p.edge, fade(age, .29, 1.6));
    if (age > .032) {
      ctx.globalAlpha = fade(age, SHELL_IMPACT_TIME, 1.2) * .5;
      ctx.fillStyle = p.smoke;
      billow(ctx, dirX * 24 * rise, -35 * rise, radius, seed);
    }
    ctx.restore();
    return;
  }
  if (age > .032) {
    const smokeLife = fade(age, SHELL_IMPACT_TIME, 1.19) * clamp((age - .032) / .19);
    ctx.globalAlpha = smokeLife * .65; ctx.fillStyle = p.smoke;
    billow(ctx, dirX * 29 * rise, dirY * 12 * rise - 43 * rise, radius * (1 + rise * .28), seed);
    ctx.globalAlpha = smokeLife * .56; ctx.fillStyle = p.haze;
    billow(ctx, dirX * 48 * rise - 7, -20 - 54 * rise, radius * .62, seed + .74);
    ctx.globalAlpha = smokeLife * .39; ctx.fillStyle = p.ash;
    billow(ctx, dirX * 51 * rise + 9, -46 * rise, radius * .46, seed - .4);
  }
  if (age < .29) {
    const heat = fade(age, .29, 1.3);
    const x = dirX * (8 + 15 * expansion), y = dirY * 9 * expansion - 9 * expansion;
    light(ctx, x, y, radius * 1.92, p, heat * .73);
    if (age < .18) ejecta(ctx, p, x, y, radius, Math.atan2(dirY, dirX), age);
    ctx.globalAlpha = heat * .93; ctx.fillStyle = p.dark; billow(ctx, x, y, radius * 1.04, seed);
    ctx.globalAlpha = heat * .91; ctx.fillStyle = p.flame; billow(ctx, x, y, radius * .91, seed + .25);
    ctx.globalAlpha = heat; ctx.fillStyle = p.edge; billow(ctx, x - dirX * 4, y - 4, radius * .69, seed + .66);
    ctx.globalAlpha = fade(age, .18, 1.4); ctx.fillStyle = p.core; billow(ctx, x - dirX * 9, y - 6, radius * .51, seed - .38);
    light(ctx, x - dirX * 7, y - 4, radius * .73, p, fade(age, .15, 1.8));
  }
  const drift = easeOut(age / .54);
  ctx.lineCap = 'round';
  for (let i = 0; i < 17; i++) {
    const angle = seed + i * 2.39996;
    const dx = dirX * .49 + Math.cos(angle), dy = dirY * .25 - .32 + Math.sin(angle) * .71;
    const life = .34 + (i % 5) * .068;
    const distance = 11 + drift * (54 + (i * 9 % 11) * 7) * size;
    const fadeOut = fade(age, life, 1.55);
    if (!fadeOut) continue;
    const x = dx * distance, y = dy * distance + age * age * 59;
    const length = (10 + i % 5 * 4) * (1 - drift * .66);
    ctx.beginPath(); ctx.moveTo(x - dx * length, y - dy * length); ctx.lineTo(x, y);
    stroke(ctx, i % 3 ? p.flame : p.dark, 5.2 - drift * 2.3, fadeOut * .78);
    stroke(ctx, i % 3 ? p.core : p.edge, 2.5 - drift * .95, fadeOut * .91);
  }
  ctx.restore();
}

/** Only the barrel selected by the last actual shot travels backward and then settles. */
export function barrelRecoil(cart: Cart, index: number, time: number) {
  const cannon = cart.cannon;
  const flash = cannon?.flash;
  const muzzle = cannon?.stats.muzzles[index];
  if (!flash || !muzzle || muzzle.x !== flash.x || muzzle.y !== flash.y) return 0;
  const age = time - flash.at;
  return age < 0 || age >= .17 ? 0 : 10 * fade(age, .17, 2.7);
}
