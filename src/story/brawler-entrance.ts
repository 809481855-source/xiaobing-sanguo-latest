import type { Pos } from '../battle/combat/model.ts';

export const BRAWLER_ENTRANCE = {
  launchX: 142, launchY: -74, flight: .93, settle: .61, apex: 224,
} as const;

export type BrawlerLeapPose = Pos & { lift: number; cel: number; startY: number; centerY: number };
export type BrawlerLanding = Pos & { at: number };

/** Ground target and animated height are independent; the actual unit exists only after both feet settle. */
export function brawlerLeapPose(age: number, landing: Pos): BrawlerLeapPose | undefined {
  const { launchX, launchY, flight, settle, apex } = BRAWLER_ENTRANCE;
  if (age < 0 || age >= flight + settle) return undefined;
  const progress = Math.min(1, age / flight);
  // The projected travel decelerates while the falling body accelerates onto its planted feet.
  const ground = progress * (1.54 - .54 * progress);
  const x = launchX + (landing.x - launchX) * ground;
  const y = launchY + (landing.y - launchY) * ground;
  const lift = 4 * apex * progress * (1 - progress);
  const recovery = age - flight;
  const cel = progress < .45 ? 0 : progress < .73 ? 1 : progress < .88 ? 2 : progress < 1 ? 3
    : recovery < .087 ? 4 : recovery < .215 ? 5 : recovery < .37 ? 6 : recovery < .51 ? 7 : 8;
  return { x, y, lift, cel, startY: launchY, centerY: landing.y };
}
