import { STRIKE_TIME, TROOP_FALL_TIME } from './combat/config.ts';
import type { Soldier } from './combat/simulation.ts';
import { troopVisuallyWalking } from './combat/troop-presentation.ts';
import { knockbackProgress, knockbackTravel } from './combat/cavalry.ts';

export const WALK_FRAMES = 8;
const TAU = Math.PI * 2;
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const ease = (x: number) => x * x * (3 - 2 * x);
const ATTACK = {
  guard: { pull: 8, thrust: 17, turn: .32, lift: 4 },
  lancer: { pull: 10, thrust: 26, turn: .17, lift: 3 },
  cavalry: { pull: 9, thrust: 24, turn: .23, lift: 8 },
  archer: { pull: 7, thrust: -9, turn: -.13, lift: 2 },
};

export type TroopPose = {
  frame: number; dx: number; dy: number; tilt: number;
  sx: number; sy: number; alpha: number; bowDraw: number;
};

export function troopFallOpacity(fallAt: number, effectTime: number) {
  const progress = (effectTime - fallAt) / TROOP_FALL_TIME;
  return 1 - ease(clamp01((progress - .63) / .37));
}

/** Pure sprite choreography. Hits, range, and projectiles still use the simulation's timing. */
export function troopPose(unit: Soldier, time: number, effectTime = time): TroopPose {
  const pose: TroopPose = { frame: 0, dx: 0, dy: 0, tilt: 0, sx: 1, sy: 1, alpha: 1, bowDraw: 0 };
  const mounted = unit.troop === 'cavalry';
  const side = unit.aimX < -.1 ? -1 : unit.aimX > .1 ? 1 : unit.team === 'ally' ? -1 : 1;

  if (unit.fallAt !== undefined) {
    const progress = clamp01((effectTime - unit.fallAt) / TROOP_FALL_TIME);
    if (progress === 0) return pose;
    pose.alpha = troopFallOpacity(unit.fallAt, effectTime);
    // Suspended units fade in the air instead of switching to a grounded fall pose.
    if (unit.airborne) return pose;
    const tumble = ease(clamp01(progress / .58));
    const recoil = Math.sin(Math.PI * clamp01(progress / .44));
    pose.dx = -side * (mounted ? 26 : 19) * tumble;
    pose.dy = -unit.aimY * tumble * 9 - recoil * 13 + tumble * 5;
    pose.tilt = -side * tumble * 1.39;
    pose.sy = 1 - .23 * tumble;
    if (unit.knockback?.at === unit.fallAt && unit.knockback) {
      const flight = knockbackProgress(effectTime - unit.knockback.at);
      pose.dx = unit.knockback.dirX * 95 * knockbackTravel(flight);
      pose.dy = unit.knockback.dirY * 95 * knockbackTravel(flight) - Math.sin(Math.PI * flight) * 40;
      pose.tilt = (unit.knockback.dirX || -side) * tumble * 1.39;
    }
    return pose;
  }

  if (unit.airborne) return pose;
  if (unit.knockback) {
    const progress = knockbackProgress(effectTime - unit.knockback.at);
    const lift = Math.sin(Math.PI * progress);
    pose.dy = -lift * 46;
    pose.tilt = (unit.knockback.dirX || -side) * .65 * lift;
    return pose;
  }

  const profile = ATTACK[unit.troop];
  if (unit.mode === 'windup' && unit.swingAt !== undefined) {
    const charge = ease(clamp01(1 - (unit.swingAt - time) / Math.max(.001, unit.stats.windup)));
    if (charge <= 1e-8) return pose;
    pose.dx = -unit.aimX * profile.pull * charge;
    pose.dy = -unit.aimY * profile.pull * charge + 4 * charge;
    pose.tilt = -side * profile.turn * .55 * charge;
    pose.sx = 1 + (unit.troop === 'archer' ? .15 : .05) * charge;
    pose.sy = 1 - (mounted ? .1 : .14) * charge;
    if (unit.troop === 'archer') pose.bowDraw = charge;
    return pose;
  }
  const recoil = clamp01((unit.strikeUntil - time) / STRIKE_TIME);
  if (recoil > 0) {
    const release = recoil ** 1.35;
    pose.dx = unit.aimX * profile.thrust * release;
    pose.dy = unit.aimY * profile.thrust * release - profile.lift * release;
    pose.tilt = side * profile.turn * release;
    pose.sx = 1 + (unit.troop === 'lancer' ? .21 : -.08) * release;
    pose.sy = 1 + (unit.troop === 'archer' ? .06 : .13) * release;
    if (unit.troop === 'archer') pose.bowDraw = release * .16;
    return pose;
  }

  if (unit.walkDistance && troopVisuallyWalking(unit, time)) {
    const cycle = (unit.walkDistance / (mounted ? 47 : 31)) % 1;
    const stride = Math.sin(TAU * cycle);
    const hop = mounted ? (1 - Math.cos(TAU * cycle)) / 2 : Math.abs(stride);
    pose.frame = 1 + Math.round(cycle * WALK_FRAMES) % WALK_FRAMES;
    pose.dx = mounted ? 0 : stride * 1.8;
    pose.dy = -hop * (mounted ? 10 : 4.2);
    pose.tilt = stride * (mounted ? .104 : .05) + (unit.charge ? side * .18 : 0);
    pose.sx = 1 + hop * .025;
    pose.sy = 1 - hop * .04;
  }
  return pose;
}
