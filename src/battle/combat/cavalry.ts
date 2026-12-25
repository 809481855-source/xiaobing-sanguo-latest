import { CAVALRY_CHARGE as CHARGE, COMBAT_STEP, STRIKE_TIME } from './config.ts';
import { attackStyle } from './attack-style.ts';
import { canEngage, cavalryCanHitAir } from './airborne.ts';
import type { Damage, Soldier, Swing } from './model.ts';
import { distance2 } from './targeting.ts';

export type ChargeOrder = { unit: Soldier; target: Soldier };
export const chargeContact = (unit: Soldier, target: Soldier) => unit.radius + target.radius + CHARGE.contactGap;
export const knockbackProgress = (age: number, duration: number = CHARGE.knockbackTime) => Math.max(0, Math.min(1, age / duration));
export const knockbackTravel = (progress: number) => 1 - (1 - progress) ** 2;

/** Decelerating displacement, measured in world units, not sprite pixels. */
export function knockbackStep(unit: Soldier, time: number) {
  const hit = unit.knockback;
  if (!hit) return undefined;
  const previous = knockbackProgress(time - hit.at - COMBAT_STEP, hit.duration);
  if (previous >= 1 - 1e-8) { unit.knockback = undefined; return undefined; }
  const current = knockbackProgress(time - hit.at, hit.duration);
  const distance = (hit.distance ?? CHARGE.knockbackDistance) * (knockbackTravel(current) - knockbackTravel(previous));
  return { dx: hit.dirX * distance, dy: hit.dirY * distance };
}

/** Confirm contact after movement. All hits are gathered before either side takes damage. */
export function collectChargeHits(orders: readonly ChargeOrder[], swings: Swing[], time: number): Damage[] {
  const hits: Damage[] = [];
  for (const { unit, target } of orders) {
    if (!canEngage(unit, target)) continue;
    if (distance2(unit, target) > (chargeContact(unit, target) + .01) ** 2) continue;
    const dx = target.x - unit.x, dy = target.y - unit.y;
    const distance = Math.hypot(dx, dy);
    const direction = distance ? { dirX: dx / distance, dirY: dy / distance } : { dirX: unit.aimX, dirY: unit.aimY };
    unit.charge = undefined;
    unit.mode = 'idle';
    unit.readyAt = time + CHARGE.recovery;
    unit.strikeUntil = time + STRIKE_TIME;
    unit.strikeDirection = direction;
    const style = attackStyle(unit.troop);
    swings.push({ x: unit.x, y: unit.y - (unit.recruitedAt === undefined ? 43 : 23),
      ...direction, style, general: false, team: unit.team, at: time });
    hits.push({ target, kind: 'melee', team: unit.team, amount: Math.round(unit.stats.damage * CHARGE.damageMultiplier),
      style, knockback: direction, ...(cavalryCanHitAir(unit) && { canHitAir: true }) });
  }
  return hits;
}

