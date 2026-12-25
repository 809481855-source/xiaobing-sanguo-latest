import manifest from '../../assets/battle/vfx/guan-yu-normal-slashes.json' with { type: 'json' };
import type { JadeSlashStage } from './combat/normal-skills/guan-yu.ts';
import { COMBAT_STEP } from './combat/config.ts';
import type { Direction, Pos, Projectile } from './combat/model.ts';
import { drawAtlasCell } from './trimmed-atlas.ts';
import type { AtlasImage } from './trimmed-atlas.ts';

export const guanYuNormalVfx = { guanYuNormal: manifest };
const CONTACT_TIME = .19;
const TRAIL_TIME = .12;
const TRAIL_STEP = 36, TRAIL_START = 12, TRAIL_LAG = 50, TRAIL_CAP = 4;
const clamp = (p: number) => Math.max(0, Math.min(1, p));
const fadePhase = (stage: JadeSlashStage) => stage === 'small' ? 'fadeSmall' : 'fadeBig';
const flightScale = (time: number) => { const p = clamp(time / .14); return .84 * (.35 + .65 * p * p * (3 - 2 * p)); };
const bearing = ({ dirX, dirY }: Direction) => Math.atan2(dirY, dirX);

/** The new blade is north-facing; the unchanged contact and release strips retain their original authoring angle. */
function stamp(ctx: CanvasRenderingContext2D, image: AtlasImage, phase: keyof typeof manifest.phases,
  progress: number, angle: number, scale: number) {
  const { cell, columns, pivot, hitPivot, muzzlePivot, basisDegrees, accentBasisDegrees, phases } = manifest;
  const hit = phase === 'hitBig' || phase === 'hitSmall';
  const muzzle = phase === 'muzzleBig' || phase === 'muzzleSmall';
  const anchor = hit ? hitPivot : muzzle ? muzzlePivot : pivot;
  const frames = phases[phase];
  const i = frames[Math.min(frames.length - 1, Math.floor(clamp(progress) * frames.length))];
  ctx.rotate(angle - (hit || muzzle ? accentBasisDegrees : basisDegrees) * Math.PI / 180);
  const sx = i % columns * cell, sy = Math.floor(i / columns) * cell;
  const x = -anchor[0] * scale, y = -anchor[1] * scale, size = cell * scale;
  drawAtlasCell(ctx, image, sx, sy, cell, cell, x, y, size, size);
}

function render(ctx: CanvasRenderingContext2D, art: AtlasImage, phase: keyof typeof manifest.phases,
  progress: number, at: Pos, angle: number, scale: number, opacity: number) {
  ctx.save();
  ctx.globalAlpha = opacity;
  ctx.translate(at.x, at.y);
  stamp(ctx, art, phase, progress, angle, scale);
  ctx.restore();
}

export function drawGuanYuTrail(ctx: CanvasRenderingContext2D, art: AtlasImage, stage: JadeSlashStage,
  pose: Pos & Direction, traveled: number, speed: number, age: number, opacity: number, _detailed: boolean) {
  if (speed <= 0 || age < 0 || age >= TRAIL_TIME) return;
  // Sample fixed distances from the launch point. The same flakes can then fade
  // at the same world positions after exhaustion or a confirmed final impact.
  const last = Math.floor((traveled - TRAIL_LAG - TRAIL_START) / TRAIL_STEP);
  const angle = bearing(pose);
  const small = stage === 'small';
  for (let i = last, stop = Math.max(0, last - TRAIL_CAP + 1); i >= stop; i--) {
    const offset = traveled - (TRAIL_START + i * TRAIL_STEP);
    const p = ((offset - TRAIL_LAG) / speed + age) / TRAIL_TIME;
    if (p >= 1) break;
    const side = (i % 2 === 0 ? 1 : -1) * (12 + (i % 3) * 4) * (small ? .76 : 1);
    const point = { x: pose.x - offset * pose.dirX - side * pose.dirY,
      y: pose.y - offset * pose.dirY + side * pose.dirX };
    // Give each flake one shape and one size for its whole life. Only the light changes.
    const round = i % 2 === 1;
    const rising = clamp(p / .13);
    const envelope = rising * rising * (3 - 2 * rising) * (1 - p) ** .82;
    render(ctx, art, 'trailMotes', round ? .25 : 0, point, angle,
      (small ? .17 : .22) * (round ? .95 : 1), opacity * .96 * envelope);
  }
}

/** Resample the last confirmed straight flight segment at the paint clock.
 * No forward prediction: an untested part of the path might contain a hit.
 */
export function interpolateGuanYuFlight(shot: Projectile, remainder: number | undefined): Projectile {
  if (shot.kind !== 'wave' || !shot.heroWave?.jadeStage || remainder === undefined || !Number.isFinite(remainder)) return shot;
  const traveled = shot.traveled ?? 0;
  const back = Math.min(traveled, shot.speed * COMBAT_STEP * (1 - clamp(remainder / COMBAT_STEP)));
  if (back <= 0) return shot;
  return { ...shot, traveled: traveled - back, x: shot.x - shot.dirX * back, y: shot.y - shot.dirY * back };
}

export function drawGuanYuFlight(ctx: CanvasRenderingContext2D, art: AtlasImage, stage: JadeSlashStage,
  pose: Pos & Direction, distance: number, speed: number, opacity: number, detailed: boolean, trailPose = pose) {
  // The blade eases off the hand; shed flakes use the same straight world path as the terminal cue.
  drawGuanYuTrail(ctx, art, stage, trailPose, distance, speed, 0, opacity, detailed);
  const time = speed > 0 ? distance / speed : 0;
  // Both stages grow uniformly from their hand-aligned release pivot; collision,
  // trajectory, animation timing and the already-confirmed hit remain unchanged.
  render(ctx, art, stage, (time / .20) % 1, pose, bearing(pose), flightScale(time), opacity);
}

export function drawGuanYuRelease(ctx: CanvasRenderingContext2D, art: AtlasImage, stage: JadeSlashStage,
  pose: Pos & Direction, progress: number) {
  render(ctx, art, stage === 'small' ? 'muzzleSmall' : 'muzzleBig', progress, pose, bearing(pose),
    stage === 'small' ? .69 : .84, Math.min(1, 2 * (1 - progress)));
}

export function drawGuanYuFade(ctx: CanvasRenderingContext2D, art: AtlasImage, stage: JadeSlashStage,
  pose: Pos & Direction, progress: number, traveled?: number, speed?: number) {
  // Preserve the exact final flight size even when a short-range blade expires while growing.
  const scale = traveled !== undefined && speed && speed > 0 ? flightScale(traveled / speed) : .84;
  render(ctx, art, fadePhase(stage), 0, pose, bearing(pose), scale, (1 - clamp(progress)) ** 1.3);
}

/** Called only from a confirmed ordinary hit; never from release, fade or terrain contact. */
export function drawGuanYuContact(ctx: CanvasRenderingContext2D, art: AtlasImage, stage: JadeSlashStage,
  point: Pos, direction: Direction, age: number, _detailed: boolean) {
  if (age < 0 || age >= CONTACT_TIME) return;
  // The first two authored cels carry the bright slash. Hold them through a
  // low-rate paint so a confirmed hit never collapses into its tiny last mote.
  const cel = age < .055 ? 0 : age < .110 ? .25 : age < .155 ? .5 : .75;
  const fade = clamp((age - .048) / (CONTACT_TIME - .048));
  // Keep the second contact smaller in silhouette, but give its thinner art
  // more scale and edge weight so it still reads beside the first. No changes
  // to the launch, flight, trail, or the number/timing of true damage events.
  const small = stage === 'small';
  const phase = small ? 'hitSmall' : 'hitBig';
  const scale = small ? 1.27 : 1.08;
  const angle = bearing(direction), opacity = (1 - fade) ** .95;
  // Reuse the same cel as a short crossing glint so the flash reads against
  // the flying crescent. It shares the true hit point and starts on that hit.
  if (age < .110) render(ctx, art, phase, cel, point, angle + Math.PI / 3, scale * .78, opacity * (small ? .80 : .68));
  render(ctx, art, phase, cel, point, angle, scale, opacity);
}


