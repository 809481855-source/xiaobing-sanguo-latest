/** Default maximum health in actual HP, not percentages or multipliers. */
export const STORY_BOSS_HP = {
  scientistFirst: 2200,
  scientistSecond: 3000,
  brawler: 5500,
  demonLubu: 8500,
} as const;
export const STORY_BOSS_HP_LIMIT = 1_000_000;
export type StoryBossHpKey = keyof typeof STORY_BOSS_HP;
export type StoryBossHpOverrides = Readonly<Partial<Record<StoryBossHpKey, number>>>;

export function isStoryBossHp(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= STORY_BOSS_HP_LIMIT;
}

export function readStoryBossHpOverrides(value: unknown): StoryBossHpOverrides {
  if (!value || typeof value !== 'object') return {};
  const fields = value as Record<string, unknown>;
  const overrides: Partial<Record<StoryBossHpKey, number>> = {};
  for (const key of Object.keys(STORY_BOSS_HP) as StoryBossHpKey[]) {
    const health = fields[key];
    if (Object.prototype.hasOwnProperty.call(fields, key) && isStoryBossHp(health)) overrides[key] = health;
  }
  return overrides;
}
