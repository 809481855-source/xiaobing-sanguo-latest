import { facingToward } from '../directional-actor.ts';
import type { Facing } from '../directional-actor.ts';
import type { Soldier } from './model.ts';

type TroopFacing = Exclude<Facing, 'idle'>;
export type TroopDisplay = {
  facing: TroopFacing;
  pending?: TroopFacing;
  pendingAt: number;
  swingAt?: number;
  distance: number;
  lastWalkAt: number;
};
export const TROOP_DISPLAY = { turnConfirm: .10, stopGrace: .12, minimumStep: .04 } as const;
const origin = { x: 0, y: 0 };
const defaultFacing = (unit: Soldier) => unit.team === 'ally' ? 'north' : 'south';

function intendedFacing(unit: Soldier): TroopFacing {
  const active = unit.targetId || unit.swingAt !== undefined || unit.entry || unit.mode === 'chasing' || !unit.hp;
  const f = active ? facingToward(origin, { x: unit.aimX, y: unit.aimY }) : 'idle';
  return f === 'idle' ? defaultFacing(unit) : f;
}

function releasedFacing(unit: Soldier, time: number): TroopFacing | undefined {
  if (!unit.hp || time >= unit.strikeUntil) return undefined;
  const direction = unit.strikeDirection;
  const f = facingToward(origin, { x: direction?.dirX ?? unit.aimX, y: direction?.dirY ?? unit.aimY });
  return f === 'idle' ? undefined : f;
}

/** Sample every combat tick, not every canvas draw. Pausing and skipped draws cannot change the pose. */
export function updateTroopDisplay(units: readonly Soldier[], time: number) {
  for (const unit of units) {
    if (!unit.hp || unit.hero || unit.storyBossForm) continue;
    const distance = unit.walkDistance ?? 0;
    const swingAt = unit.swingAt !== undefined && unit.mode === 'windup' &&
      unit.swingAt - time <= unit.stats.windup * .74 ? unit.swingAt : undefined;
    const strike = releasedFacing(unit, time);
    const next = strike ?? intendedFacing(unit);
    const state = unit.troopDisplay ??= { facing: next, pendingAt: time, distance: 0, lastWalkAt: -Infinity };
    if (distance - state.distance >= TROOP_DISPLAY.minimumStep) state.lastWalkAt = time;
    state.distance = distance;
    const startingAttack = swingAt !== undefined && state.swingAt !== swingAt;
    state.swingAt = swingAt;
    if (strike || startingAttack) {
      // The weapon and body face the actual locked target on a committed strike.
      state.facing = next;
      state.pending = undefined;
    } else if (swingAt !== undefined || next === state.facing) {
      // No direction swaps during the same windup or from one stray aim sample.
      state.pending = undefined;
    } else if (state.pending !== next) {
      state.pending = next;
      state.pendingAt = time;
    } else if (time - state.pendingAt + 1e-8 >= TROOP_DISPLAY.turnConfirm) {
      state.facing = next;
      state.pending = undefined;
    }
  }
}

export function troopVisualFacing(unit: Soldier, time: number): TroopFacing {
  return releasedFacing(unit, time) ?? unit.troopDisplay?.facing ?? intendedFacing(unit);
}

export function troopVisuallyWalking(unit: Soldier, time: number) {
  if (!unit.hp || unit.airborne || unit.entry?.airdrop || unit.knockback || unit.swingAt !== undefined || time < unit.strikeUntil) return false;
  return unit.troopDisplay ? time - unit.troopDisplay.lastWalkAt <= TROOP_DISPLAY.stopGrace : unit.mode === 'chasing';
}
