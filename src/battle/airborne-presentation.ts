import { airborneLift, airbornePhase } from './combat/airborne.ts';
import { hitY } from './combat/damage.ts';
import type { Projectile, Soldier } from './combat/model.ts';

export type AirbornePose = { lift: number; sway: number };

/** One suspended pose for entry, aim, fire and retreat. No ground stride or landing. */
export function airbornePose(unit: Soldier, time: number): AirbornePose | undefined {
  const reaction = unit.knockback;
  if (!unit.airborne && reaction?.lift && reaction.duration) {
    const p = (time - reaction.at) / reaction.duration;
    if (p >= 0 && p < 1) return { lift: Math.sin(Math.PI * p) * reaction.lift, sway: 0 };
  }
  if (!unit.airborne) return;
  const lift = airborneLift(unit, time);
  return { lift, sway: Math.cos(airbornePhase(unit, time) * .5) * 2 };
}

/** Paint ordinary missiles between the visible release and target, without changing simulation travel. */
export function airborneProjectile(shot: Projectile, target?: Soldier): Projectile {
  const air = shot.airView;
  if (!air) return shot;
  const traveled = shot.traveled ?? 0;
  const distance = target && !shot.flight ? traveled + Math.hypot(target.x - shot.x, hitY(target) - shot.y) : air.distance;
  const progress = shot.flight ? shot.flight.tick / shot.flight.arc.ticks : traveled / Math.max(1, distance);
  const p = Math.max(0, Math.min(1, progress));
  const lift = air.from + (air.to - air.from) * p;
  const dirY = shot.dirY - (air.to - air.from) / Math.max(1, distance);
  const length = Math.hypot(shot.dirX, dirY);
  return { ...shot, y: shot.y - lift, ...(length > 1e-8 && { dirX: shot.dirX / length, dirY: dirY / length }) };
}
