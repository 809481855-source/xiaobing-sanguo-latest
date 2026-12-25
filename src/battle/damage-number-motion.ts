import { DAMAGE_NUMBER_TIME, DAMAGE_NUMBER_TIMING } from './combat/config.ts';

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));
const mix = (from: number, to: number, t: number) => from + (to - from) * t;
const DAMAGE_NUMBER_SCALE = 1.4;

export const damageNumberOffset = (lane: number) =>
  lane === 0 ? 0 : (lane % 2 ? 1 : -1) * Math.min(Math.ceil(lane / 2), 2) * 14;

const easeOut = (t: number) => 1 - (1 - clamp01(t)) ** 3;

export function damageNumberRest(critical: boolean) {
  return { scale: DAMAGE_NUMBER_SCALE, rise: critical ? 11 : 8, drift: critical ? 6 : 4 };
}

/** One sharp impact accent, then a quiet hold. No second bounce on exit. */
export function damageNumberPose(age: number, critical: boolean) {
  if (age < 0 || age + 1e-9 >= DAMAGE_NUMBER_TIME) return undefined;
  const { enter, hold, fade } = DAMAGE_NUMBER_TIMING;
  const snap = critical ? .058 : .045;
  const peak = critical ? 1.13 : 1.045;
  const settle = clamp01((age - snap) / (enter - snap));
  const scale = age < snap
    ? mix(critical ? .73 : .80, peak, easeOut(age / snap))
    : mix(peak, 1, settle * settle * (3 - 2 * settle));
  const travel = easeOut(age / enter);
  const rest = damageNumberRest(critical);
  return {
    scale: scale * rest.scale,
    rise: rest.rise * travel,
    drift: rest.drift * travel,
    accent: (1 - clamp01(age / .095)) ** 2,
    alpha: 1 - clamp01((age - enter - hold) / fade),
  };
}
