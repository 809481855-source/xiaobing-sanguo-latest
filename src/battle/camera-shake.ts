import { TEAMS } from './catalog.ts';
import type { Direction } from './combat/model.ts';
import type { CombatVisuals } from './combat/presentation.ts';
import { shellDirection } from './cannon-fx.ts';

const SHAKE_TIME = .10;
const SHAKE_GAP = .20;

type CannonEvents = Pick<CombatVisuals, 'carts' | 'impacts' | 'shellMisses' | 'brawlerLanding'>;
type Kick = { at: number; strength: number; direction: Direction };

export function battleShake({ carts, impacts, shellMisses, brawlerLanding }: CannonEvents, time: number) {
  const ageSinceLanding = brawlerLanding ? time - brawlerLanding.at : Infinity;
  if (ageSinceLanding >= 0 && ageSinceLanding < .18) {
    const weight = (1 - ageSinceLanding / .18) ** 2;
    return { x: 0, y: -7 * weight * Math.cos(ageSinceLanding * 28) };
  }
  const kicks: Kick[] = [];
  const addKick = (at: number, strength: number, direction: Direction) => {
    const age = time - at;
    if (age >= 0 && age < SHAKE_GAP + SHAKE_TIME) kicks.push({ at, strength, direction });
  };
  for (const team of TEAMS) {
    const flash = carts[team]?.cannon?.flash;
    if (flash) addKick(flash.at, 2.7, flash);
  }
  for (const hit of impacts) {
    if (hit.kind === 'shell') addKick(hit.at, hit.target === 'cart' ? 3.3 : 2.7, shellDirection(hit));
    else if (hit.tornado && hit.direction) addKick(hit.at, 4.2, hit.direction);
  }
  for (const miss of shellMisses) addKick(miss.at, 2.3, shellDirection(miss));

  // Only the first event of a close burst shakes the camera. On the same tick, use the strongest kick.
  kicks.sort((a, b) => a.at - b.at || b.strength - a.strength);
  let previousAt = -Infinity;
  for (const kick of kicks) {
    const gap = kick.at - previousAt;
    previousAt = kick.at;
    const age = time - kick.at;
    if (gap + 1e-8 < SHAKE_GAP || age + 1e-8 >= SHAKE_TIME) continue;
    // One directional push eases back to rest without oscillating.
    const recoil = kick.strength * (1 - age / SHAKE_TIME) ** 2;
    return { x: -kick.direction.dirX * recoil, y: -kick.direction.dirY * recoil };
  }
  return { x: 0, y: 0 };
}
