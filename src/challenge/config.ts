import { SOLDIERS } from '../battle/catalog.ts';
import type { Troop } from '../battle/catalog.ts';
import data from './enemy-waves.json' with { type: 'json' };

type Monster = { lane: number; troop: Troop };

function requireConfig(valid: boolean, field: string) {
  if (!valid) throw new Error(`Invalid challenge/enemy-waves.json: ${field}`);
}

const positive = (n: number) => Number.isFinite(n) && n > 0;
const whole = (n: number) => Number.isSafeInteger(n) && n > 0;
const isTroop = (name: string): name is Troop => SOLDIERS.some(troop => troop === name);

requireConfig(Number.isFinite(data.firstWaveIn) && data.firstWaveIn >= 0, 'firstWaveIn must be nonnegative');
requireConfig(whole(data.maxEnemies), 'maxEnemies must be a positive integer');
requireConfig(whole(data.eliteGroupSize), 'eliteGroupSize must be a positive integer');
for (const troop of SOLDIERS) {
  requireConfig(positive(data.moveSpeedByTroop?.[troop]), `moveSpeedByTroop.${troop} must be positive`);
}
requireConfig(data.waves.length > 0, 'at least one wave is required');

export const PASS = {
  ...data,
  waves: data.waves.map(({ batches, ...wave }, i) => {
    const path = `waves[${i}]`;
    for (const troop of SOLDIERS) {
      const stats = wave.troopStats?.[troop];
      requireConfig(!!stats && whole(stats.hp) && Number.isSafeInteger(stats.damage) && stats.damage >= 0,
        `${path}.troopStats.${troop} needs integer hp >= 1 and damage >= 0`);
    }
    requireConfig(positive(wave.interval) && whole(wave.count), `${path} needs a positive interval and an integer count >= 1`);
    requireConfig(batches.length > 0, `${path} needs at least one batch`);
    return {
      ...wave,
      batches: batches.map((troops, j): Monster[] => {
        const key = `${path}.batches[${j}]`;
        requireConfig(troops.length > 0 && troops.length <= Math.min(5, data.maxEnemies), `${key} must fit the five lanes and maxEnemies`);
        return troops.map((troop, lane) => {
          if (!isTroop(troop)) throw new Error(`Invalid challenge/enemy-waves.json: ${key} has unknown troop ${troop}`);
          return { troop, lane: lane + (5 - troops.length) / 2 };
        });
      }),
    };
  }),
};

export const TOTAL_ENEMIES = PASS.waves.reduce((total, wave) => total + wave.count, 0);
