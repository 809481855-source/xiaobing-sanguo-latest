import type { Pos } from '../battle/combat/model.ts';

/** Story presentation clock (seconds). No combat or unlock runs during the ceremony. */
export const SCIENTIST_RESCUE = { kneel: .58, charge: .72, launch: 1.08, contact: 1.68, rise: 2.36, standing: 2.86, end: 3.25 } as const;
export type ScientistRescue = Pos & { at: number };
export type StoryRescue = ScientistRescue & { actor: 'scientist' | 'brawler' | 'demon-lubu'; bossId?: string; airborneLift?: number };
export const RESCUE_LANDING_TIME = .24;

/** The same authored weight shift is reversed when the healed doctor stands up. */
export function scientistRescueCel(age: number): number | undefined {
  const R = SCIENTIST_RESCUE;
  if (age >= R.standing) return undefined;
  if (age < R.kneel) return age < .17 ? 0 : age < .37 ? 1 : 2;
  if (age >= R.rise) return age < R.rise + .18 ? 2 : age < R.rise + .34 ? 1 : 0;
  return Math.floor((age - R.kneel) * 2.45) % 2 ? 3 : 2;
}
