import type { Target } from './model.ts';

/** Eligibility for acquiring or maintaining a lock, not for already-released/area damage. */
export function canAutoTarget(target: Target) {
  return target.kind === 'cart' || target.scientistUntargetableUntil === undefined;
}
