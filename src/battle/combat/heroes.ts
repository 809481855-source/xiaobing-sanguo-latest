import { STANDARD_HERO_NAMES } from '../catalog.ts';
import type { HeroSprite, Troop } from '../catalog.ts';

/** The general pool is independent of the portraits on the carts. */
export const HERO_TROOPS = {
  'hero-liu-bei': 'guard',
  'hero-cao-cao': 'cavalry',
  'hero-zhuge-liang': 'archer',
  'hero-guan-yu': 'lancer',
  'hero-zhang-fei': 'guard',
  'hero-lu-bu': 'cavalry',
  'hero-diao-chan': 'archer',
  'hero-sima-yi': 'archer',
  'hero-zhou-yu': 'cavalry',
  'hero-scientist': 'archer',
  'hero-brawler': 'guard',
} as const satisfies Record<HeroSprite, Troop>;

// Backline supports are lighter; frontline guards and brawlers can take more hits.
export const HERO_BASE_HP = {
  'hero-liu-bei': 430,
  'hero-cao-cao': 400,
  'hero-zhuge-liang': 320,
  'hero-guan-yu': 470,
  'hero-zhang-fei': 520,
  'hero-lu-bu': 500,
  'hero-diao-chan': 300,
  'hero-sima-yi': 340,
  'hero-zhou-yu': 360,
  'hero-scientist': 350,
  'hero-brawler': 510,
} as const satisfies Record<HeroSprite, number>;

export type General = Readonly<{ hero: HeroSprite; troop: Troop }>;
export const STANDARD_HERO_POOL = (Object.keys(HERO_TROOPS) as HeroSprite[]).filter(hero => hero in STANDARD_HERO_NAMES);
const HERO_POOL = STANDARD_HERO_POOL;

export function drawGenerals(count: number, random: () => number): General[] {
  if (!Number.isInteger(count) || count < 0 || count > HERO_POOL.length) {
    throw new RangeError(`Cannot draw ${count} generals from ${HERO_POOL.length} heroes`);
  }
  const pool = [...HERO_POOL];
  // Partial Fisher–Yates: each slot draws once from the remaining heroes.
  return Array.from({ length: count }, (_, index) => {
    const picked = index + Math.floor(random() * (pool.length - index));
    [pool[index], pool[picked]] = [pool[picked], pool[index]];
    const hero = pool[index];
    return { hero, troop: HERO_TROOPS[hero] };
  });
}
