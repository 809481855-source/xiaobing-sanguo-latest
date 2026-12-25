import { GENERAL_SLOTS, HERO_SLOT_RECTS } from '../catalog.ts';
import type { HeroSprite, Team } from '../catalog.ts';
import { ALLY_CART_BASE, BATTLE_TIME_LIMIT, CART_CANNONS, LORD_SKILLS } from './config.ts';
import type { CommanderStats, RecruitPosition } from './config.ts';
import type { CombatSetup, Formation, SoldierSpawn } from './model.ts';
import { drawGenerals } from './heroes.ts';
import type { General } from './heroes.ts';
import type { LevelPlan } from './level.ts';
import { CURRENT_COMMAND_SKILL_LABELS } from './skill-presets.ts';

// Both formations use their own PSD placement; the center leads each line.
const ENEMY_ROSTER = [
  { hero: 'hero-sima-yi', troop: 'archer' }, { hero: 'hero-lu-bu', troop: 'lancer' },
  { hero: 'hero-zhang-fei', troop: 'guard' }, { hero: 'hero-zhou-yu', troop: 'cavalry' },
  { hero: 'hero-diao-chan', troop: 'archer' },
] as const satisfies readonly [General, General, General, General, General];

export { GENERAL_SLOTS } from '../catalog.ts';

const INFANTRY_WAVE: readonly RecruitPosition[] = [
  { x: 150, troop: 'cavalry', raidLane: 88 }, { x: 234, troop: 'lancer' },
  { x: 318, troop: 'archer' }, { x: 402, troop: 'guard' },
  { x: 486, troop: 'lancer' }, { x: 570, troop: 'archer' },
];
const CAVALRY_WAVE = [114, 184, 536, 606].map((x, index): RecruitPosition => ({
  x, troop: 'cavalry', raidLane: index < 2 ? 88 : 632,
}));
const WAVE_TIMING = { firstWaveAt: .95, waveInterval: 2.3, maxAlive: 26 };
const REGULAR_COMMANDER: CommanderStats = { ...WAVE_TIMING, waveInterval: LORD_SKILLS.recruit.cooldown, wave: INFANTRY_WAVE };
export const COMMANDERS: Readonly<Record<Team, CommanderStats>> = {
  ally: { ...REGULAR_COMMANDER, lordLevel: 1 },
  enemy: { ...REGULAR_COMMANDER, lordLevel: 1 },
};
const LEGACY_COMMANDERS = {
  ally: {
    ...WAVE_TIMING, wave: INFANTRY_WAVE,
    skill: { kind: 'heal', firstAt: 7.25, cooldown: 8, amount: 12, targets: 8 },
  },
  enemy: {
    ...WAVE_TIMING, wave: INFANTRY_WAVE,
    skill: { kind: 'reinforce', firstAt: 8.4, cooldown: 8.8, wave: CAVALRY_WAVE },
  },
} as const satisfies Readonly<Record<Team, CommanderStats>>;
export const SKILL_NAMES = CURRENT_COMMAND_SKILL_LABELS;

export const PLAYER_DEPLOYMENT = { deploymentTime: .65, generalInterval: 2 } as const;

export function draftPlayerGenerals(random = Math.random, team: Team = 'ally'): SoldierSpawn[] {
  const roster = drawGenerals(HERO_SLOT_RECTS[team].length, random);
  return GENERAL_SLOTS.filter(slot => slot.team === team).map(({ number, rect, ...slot }) => {
    const { hero, troop } = roster[number - 1];
    return { ...slot, hero, troop };
  });
}

/** Both modes initialize the same player side; only their opposition and objectives differ. */
export function createPlayerCombatSetup(lineup: readonly SoldierSpawn[], playerProgression = false,
  bonusHeroes: readonly HeroSprite[] = [], playerHeroPool?: readonly HeroSprite[]) {
  return {
    ...PLAYER_DEPLOYMENT, playerProgression, bonusHeroes, playerHeroPool, soldiers: lineup, carts: { ally: ALLY_CART_BASE },
    command: { teams: { ally: COMMANDERS.ally }, timeLimit: BATTLE_TIME_LIMIT },
  } satisfies CombatSetup;
}

/** Progression versus uses the same setup on both sides; scripted levels keep their roster. */
export function createBattleFormation(random = Math.random, level: LevelPlan | null = null, playerProgression = false,
  bonusHeroes: readonly HeroSprite[] = [], playerHeroPool?: readonly HeroSprite[]): Formation {
  const player = createPlayerCombatSetup(playerProgression ? [] : draftPlayerGenerals(random), playerProgression, bonusHeroes, playerHeroPool);
  const mirror = playerProgression && !level;
  return {
    ...player,
    enemyProgression: mirror,
    level: level ?? undefined,
    command: { teams: {
      ...player.command.teams,
      // Only legacy scripted levels supply fixed reinforcements instead of the normal player flow.
      ...(level ? {
        ally: { ...LEGACY_COMMANDERS.ally, maxAlive: 20 },
        enemy: { ...LEGACY_COMMANDERS.enemy, maxAlive: 20, skill: { ...LEGACY_COMMANDERS.enemy.skill, firstAt: 23, cooldown: 60 } },
      } : { enemy: COMMANDERS.enemy }),
    }, timeLimit: player.command.timeLimit },
    soldiers: [
      ...player.soldiers,
      ...(mirror ? [] : GENERAL_SLOTS.filter(slot => slot.team === 'enemy').map(({ number, rect, ...slot }) => {
        const { hero, troop } = ENEMY_ROSTER[number - 1];
        return { ...slot, hero, troop };
      })),
    ],
    carts: {
      ...player.carts,
      enemy: { ...ALLY_CART_BASE, x: 358, y: 373,
        cannon: mirror ? { ...ALLY_CART_BASE.cannon, lofted: true, muzzles: CART_CANNONS.enemy.muzzles } : CART_CANNONS.enemy },
    },
  };
}
