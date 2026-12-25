import { canAutoTarget } from './auto-target.ts';
import type { Soldier, Target } from './model.ts';
import { attackStyle, isHeroAttackStyle } from './attack-style.ts';

/** Projection in design pixels. Body height does not affect the combat plane. */
export const AIRBORNE_VISUAL = { height: 60, bob: 4, radiansPerSecond: 2.8 } as const;

export function airbornePhase(unit: Pick<Soldier, 'x' | 'team'>, time: number) {
  return time * AIRBORNE_VISUAL.radiansPerSecond + unit.x * .018 + (unit.team === 'enemy' ? 1.6 : 0);
}

export function airborneLift(unit: Pick<Soldier, 'x' | 'team' | 'airborne' | 'brawlerJumpLift'>, time: number) {
  return unit.airborne ? AIRBORNE_VISUAL.height + Math.sin(airbornePhase(unit, time)) * AIRBORNE_VISUAL.bob : unit.brawlerJumpLift ?? 0;
}

export function aboveGround(unit: Pick<Soldier, 'airborne' | 'brawlerJumpLift'>) {
  return !!unit.airborne || (unit.brawlerJumpLift ?? 0) > 1e-8;
}

export const cavalryCanHitAir = (attacker: Soldier) => attacker.troop === 'cavalry' && !attacker.hero && !attacker.elite;

/** Ranged units and ordinary cavalry can engage airborne units; other ground melee cannot. */
export function canEngage(attacker: Soldier, target: Target): boolean {
  if (!canAutoTarget(target)) return false;
  if (target.kind !== 'soldier' || !aboveGround(target)) return true;
  return attacker.stats.weapon.kind === 'arrow' ||
    cavalryCanHitAir(attacker) ||
    (!!attacker.hero && isHeroAttackStyle(attackStyle(attacker.troop, attacker.hero)));
}