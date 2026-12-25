/** All maps use the original 720x1600 field; IDs also identify existing WeChat subpackages. */
export const BATTLE_BACKGROUNDS = [
  { id: 'trail', path: 'assets/battle/backgrounds/trail.jpg' },
  { id: 'camp', path: 'assets/battle/backgrounds/camp.jpg' },
  { id: 'river', path: 'assets/battle/backgrounds/coast.jpg' },
  { id: 'guandu', path: 'assets/battle/backgrounds/dunes.jpg' },
  { id: 'snow', path: 'assets/battle/backgrounds/meadow.jpg' },
  { id: 'chibi', path: 'assets/battle/backgrounds/chibi.webp' },
  { id: 'night', path: 'assets/battle/backgrounds/night.webp' },
  { id: 'weicamp', path: 'assets/battle/backgrounds/weicamp.webp' },
  { id: 'riverside', path: 'assets/battle/backgrounds/riverside.webp' },
  { id: 'winter', path: 'assets/battle/backgrounds/winter.webp' },
] as const;

export const DEFAULT_BACKGROUND = BATTLE_BACKGROUNDS[0];
export type BattleBackground = typeof BATTLE_BACKGROUNDS[number];
