/** Presentation-only arrival. Combat starts when this sequence has completed. */
export const DEMON_LUBU_ENTRANCE = { duration: 2.8 } as const;
const smooth = (a: number, b: number, value: number) => {
  const p = Math.max(0, Math.min(1, (value - a) / (b - a)));
  return p * p * (3 - 2 * p);
};
export function demonLubuEntrancePose(age: number, x: number, y: number) {
  if (age < 0 || age >= DEMON_LUBU_ENTRANCE.duration) return undefined;
  const open = smooth(0, .55, age) * (1 - smooth(2.1, 2.8, age));
  const emerge = smooth(.55, 1.8, age);
  // Subtle planted steps while the existing still moves forward; settle exactly at the combat footpoint.
  const step = Math.sin(emerge * Math.PI * 4) * 4 * Math.sin(emerge * Math.PI);
  // Fade in the animated body as a whole; crossfade to idle only after the flourish.
  // Keeping the two distinct character poses apart avoids a double-face ghost on entrance.
  const flourishAlpha = 1 - smooth(2.05, 2.2, age);
  const flourishFrame = Math.max(0, Math.min(15, 15 - Math.floor(smooth(.55, 1.9, age) * 16)));
  return { age, x, y, open, flourishAlpha, flourishFrame, bodyAlpha: smooth(.55, 1.1, age),
    bodyY: y - 55 * (1 - emerge) - step, bodyScale: .85 + .15 * emerge };
}
