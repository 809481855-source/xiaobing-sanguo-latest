import type { Impact } from './combat/model.ts';
import type { GoldHitStamp } from './hit-stamp.ts';

/** Short, periodic transparent flashes; successive hits never hold the body solid red. */
export function brawlerDamageFlash(impacts: readonly Impact[], id: string, time: number): GoldHitStamp | undefined {
  const period = .18, flash = .065;
  const phase = ((time % period) + period) % period;
  if (phase >= flash) return;
  for (let i = impacts.length - 1; i >= 0; i--) {
    const hit = impacts[i], age = time - hit.at;
    if (hit.targetId === id && age >= 0 && age < .12)
      return { tone: 'red', opacity: .34 * (1 - .45 * phase / flash) };
  }
}

/** Subtle breathing, anchored to the feet and driven only by battle time. */
export function brawlerIdleScale(time: number) {
  const breath = Math.sin(time * Math.PI * 2 / 1.35);
  return { x: 1 + .012 * breath, y: 1 - .012 * breath };
}
