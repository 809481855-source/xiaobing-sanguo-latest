import { NEW_RECRUIT_SOURCES, NEW_RECRUIT_WALK_SOURCES } from './battle/new-recruits.ts';
import { STORY_RESOURCES } from './story/assets.ts';
import { BATTLE_BACKGROUNDS } from './battle/background-catalog.ts';
import { HERO_SKILL_IMAGES } from './battle/resources/normal-skills.ts';
import { HERO_ULTIMATE_IMAGES } from './battle/resources/hero-ultimates.ts';
import audioBank from '../assets/audio/manifest.json' with { type: 'json' };
import { CART_LAYERS, HERO_DIRECTION_FRAMES, STANDARD_HERO_NAMES, HUD_SPRITES, LORD_ATTACK_ATLAS, LORD_PORTRAITS, LORDS, SOLDIERS, SPRITES, TEAMS } from './battle/catalog.ts';
import { heroAttackAtlases } from './battle/hero-attack-atlas.ts';
import { runtimeAtlas } from './battle/trimmed-atlas.ts';
import { troopAttackAtlases } from './battle/troop-attack-atlas.ts';
import type { HeroDirectionSprite, HeroSprite, HudSprite, LordPortrait, Sprite } from './battle/catalog.ts';

export { HERO_SKILL_IMAGES, HERO_SKILL_SOURCES } from './battle/resources/normal-skills.ts';
export { HERO_ULTIMATE_IMAGES } from './battle/resources/hero-ultimates.ts';

export { audioBank };
export const audioPath = (key: keyof typeof audioBank) => `assets/audio/${audioBank[key].file}`;

export const LOGIN_IMAGES = ['assets/login/mode-background.png', 'assets/login/login-screen.jpg',
  'assets/login/login-start.png', 'assets/login/login-settings.png'] as const;

const imageKeys = new Set<Sprite>([
  'coin', 'coin-drop', ...Object.keys(STANDARD_HERO_NAMES) as HeroSprite[],
  ...Object.keys(LORD_PORTRAITS) as LordPortrait[],
  LORD_ATTACK_ATLAS,
  ...Object.keys(HERO_DIRECTION_FRAMES) as HeroDirectionSprite[],
  ...TEAMS.map(team => LORDS[team].shadow),
  ...TEAMS.flatMap(team => CART_LAYERS[team].map(layer => layer.sprite)),
]);
const troopKeys = TEAMS.flatMap(team => SOLDIERS.map(troop => `${team}-${troop}` as const));
export const BATTLE_IMAGES = [...imageKeys].map(key => [key, `assets/battle/${SPRITES[key].file}`] as const);
export const HUD_IMAGES = (Object.keys(HUD_SPRITES) as HudSprite[]).map(key => [key, `assets/battle/hud/${HUD_SPRITES[key].file}`] as const);
export const HERO_ATTACK_SOURCES = (Object.keys(heroAttackAtlases) as HeroSprite[]).map(key =>
  [key, `assets/battle/hero-attacks/${heroAttackAtlases[key]!.file}`] as const);
// Retired troop and elite sheets were removed; all modes use current recruit atlases.
type TeamName = typeof TEAMS[number];
type SoldierName = typeof SOLDIERS[number];
type OldTroopKey = `${TeamName}-${SoldierName}`;
type EliteKey = `motion-${SoldierName}` | "aura";
type EliteAttackKey = `attacks-${SoldierName}`;
export const TROOP_ATTACK_SOURCES: readonly (readonly [OldTroopKey, string])[] = [];
export const TROOP_IMAGES: readonly (readonly [OldTroopKey, string])[] = [];
export const ELITE_BODY_IMAGES: readonly (readonly [EliteKey, string])[] = [];
export const ELITE_ATTACK_SOURCES: readonly (readonly [EliteAttackKey, string])[] = [];

const resolvedAtlases = <Key extends string>(entries: readonly (readonly [Key, string])[]) =>
  entries.map(([key, source]) => [key, runtimeAtlas(source)] as const);
export const HERO_ATTACK_IMAGES = resolvedAtlases(HERO_ATTACK_SOURCES);
export const TROOP_ATTACK_IMAGES = resolvedAtlases(TROOP_ATTACK_SOURCES);
export const ELITE_ENEMY_IMAGES = [...ELITE_BODY_IMAGES, ...resolvedAtlases(ELITE_ATTACK_SOURCES)];

const imageResources = <Group extends string>(entries: readonly (readonly [string, string])[], group: Group) =>
  [...new Set(entries.map(([, path]) => path))].map(path => ({ path, mime: path.endsWith('.webp') ? 'image/webp' : 'image/png', group }) as const);

// The runtime loads these paths directly; build tools package this same list.
export const RUNTIME_RESOURCES = [
  ...STORY_RESOURCES,
  ...BATTLE_BACKGROUNDS.map(({ path }) => ({ path, mime: path.endsWith('.webp') ? 'image/webp' : 'image/jpeg', group: 'battle-backgrounds' })),
  ...BATTLE_IMAGES.map(([, path]) => ({ path, mime: 'image/png', group: 'battle' })),
  ...HUD_IMAGES.map(([, path]) => ({ path, mime: 'image/png', group: 'battle' })),
  ...imageResources(HERO_ATTACK_IMAGES, 'hero-attacks'),
  ...imageResources(HERO_SKILL_IMAGES, 'hero-skills'),
  ...imageResources(HERO_ULTIMATE_IMAGES, 'hero-skills'),
  ...imageResources(TROOP_ATTACK_IMAGES, 'troop-attacks'),
  ...imageResources(resolvedAtlases([...NEW_RECRUIT_SOURCES, ...NEW_RECRUIT_WALK_SOURCES]), 'troop-attacks'),
  ...TROOP_IMAGES.map(([, path]) => ({ path, mime: 'image/png', group: 'troop-motion' })),
  ...imageResources(ELITE_ENEMY_IMAGES, 'elite-enemy'),
  ...LOGIN_IMAGES.map(path => ({ path, mime: path.endsWith('.webp') ? 'image/webp' : path.endsWith('.png') ? 'image/png' : 'image/jpeg', group: 'login' })),
  ...(Object.keys(audioBank) as (keyof typeof audioBank)[]).map(key => ({
    path: audioPath(key), mime: 'audio/wav', group: 'audio',
  })),
] as const;
