import { NEW_RECRUIT_SOURCES, NEW_RECRUIT_WALK_SOURCES } from './new-recruits.ts';
import type { NewRecruitKind, NewRecruitWalkKey } from './new-recruits.ts';
import { BATTLE_IMAGES, ELITE_ATTACK_SOURCES, ELITE_BODY_IMAGES, HERO_ATTACK_SOURCES, HERO_SKILL_SOURCES, HERO_ULTIMATE_IMAGES, HUD_IMAGES, TROOP_ATTACK_SOURCES, TROOP_IMAGES } from '../resources.ts';
import { heroAttackAtlases } from './hero-attack-atlas.ts';
import { createAtlasLoader } from './trimmed-atlas.ts';
import type { AtlasImage } from './trimmed-atlas.ts';
import type { HeroAttackArt } from './hero-attack-atlas.ts';
import type { HeroSprite, HudSprite, Sprite, TroopSprite } from './catalog.ts';
import type { Soldier } from './combat/model.ts';
import type { HeroSkillArt } from './hero-skill-sequence.ts';
import type { ScientistRiftArt } from './scientist-rift-fx.ts';
import type { ScientistCrushArt } from './scientist-crush-fx.ts';
import type { ImageLoader } from './image-loader.ts';

export * from './catalog.ts';

type EliteBody = typeof ELITE_BODY_IMAGES[number][0];
type EliteAttack = typeof ELITE_ATTACK_SOURCES[number][0];
export type Art = Partial<Record<Sprite, CanvasImageSource>> & {
  storyBodies?: Partial<Record<1 | 2, CanvasImageSource>>;
  brawlerStills?: CanvasImageSource;
  brawlerPunch?: CanvasImageSource;
  brawlerPunchFx?: CanvasImageSource;
  brawlerKneel?: CanvasImageSource;
  brawlerLeap?: CanvasImageSource;
  brawlerHeavyPose?: CanvasImageSource;
  brawlerLanding?: CanvasImageSource;
  scientistRescueWisp?: CanvasImageSource;
  scientistBlink?: CanvasImageSource;
  scientistWalk?: CanvasImageSource;
  scientistKneel?: CanvasImageSource;
  scientistThrow?: CanvasImageSource;
  scientistCrush?: ScientistCrushArt;
  scientistRift?: ScientistRiftArt;
  eliteEnemies?: Partial<Record<EliteBody, CanvasImageSource> & Record<EliteAttack, AtlasImage>>;
  heroSkills?: HeroSkillArt;
  heroUltimates?: Partial<Record<'tornado' | 'guanSpin' | 'guanOverhead' | 'guanBody' | 'guanBlade' | 'ready' | 'charge' | 'cao' | 'zhuge' | 'zhou', CanvasImageSource>>;
  heroAttacks?: Partial<Record<HeroSprite, HeroAttackArt>>;
  troopAttacks?: Partial<Record<TroopSprite, AtlasImage>>;
  newRecruits?: Partial<Record<NewRecruitKind, AtlasImage>>;
  newRecruitWalks?: Partial<Record<NewRecruitWalkKey, AtlasImage>>;
  troopMotion?: Partial<Record<TroopSprite, CanvasImageSource>>;
  hud?: Partial<Record<HudSprite, CanvasImageSource>>;
};

const loadEntries = <Key extends string, Image>(entries: readonly (readonly [Key, string])[], load: (path: string) => Promise<Image>) =>
  Promise.all(entries.map(async ([key, path]) => [key, await load(path)] as const));

/** The minimum complete battlefield: bodies, movement, carts and HUD. */
export async function loadBattleCoreArt(load: ImageLoader): Promise<Art> {
  const [images, motion, hud] = await Promise.all([
    loadEntries(BATTLE_IMAGES, load), loadEntries(TROOP_IMAGES, load), loadEntries(HUD_IMAGES, load),
  ]);
  return { ...Object.fromEntries(images), troopMotion: Object.fromEntries(motion), hud: Object.fromEntries(hud) };
}

/** Enrich an already usable field without allowing slow cosmetics to block a mode. */
export function streamBattleEnhancements(art: Art, load: ImageLoader, onReady: () => void) {
  const atlas = createAtlasLoader(load);
  const schedule = <T>(path: string, read: (path: string) => Promise<T>, apply: (image: T) => void) => {
    void read(path).catch(() => read(path)).then(image => { apply(image); onReady(); }, error => {
      console.warn('战斗扩展资源加载失败', path, error);
    });
  };
  for (const [key, path] of HERO_SKILL_SOURCES)
    schedule(path, atlas, image => { (art.heroSkills ??= {})[key] = image; });
  for (const [key, path] of HERO_ULTIMATE_IMAGES)
    schedule(path, load, image => { (art.heroUltimates ??= {})[key] = image; });
  for (const [key, path] of ELITE_BODY_IMAGES)
    schedule(path, load, image => { (art.eliteEnemies ??= {})[key] = image; });
  for (const [key, path] of ELITE_ATTACK_SOURCES)
    schedule(path, atlas, image => { (art.eliteEnemies ??= {})[key] = image; });
  for (const [key, path] of NEW_RECRUIT_SOURCES)
    schedule(path, atlas, image => { (art.newRecruits ??= {})[key] = image; });
  for (const [key, path] of NEW_RECRUIT_WALK_SOURCES)
    schedule(path, atlas, image => { (art.newRecruitWalks ??= {})[key] = image; });
}

export async function loadBattleBaseArt(load: ImageLoader): Promise<Art> {
  const atlas = createAtlasLoader(load);
  const [images, motion, hud, skills, elite, eliteAttacks, newRecruits, newRecruitWalks, ultimates] = await Promise.all([
    loadEntries(BATTLE_IMAGES, load), loadEntries(TROOP_IMAGES, load), loadEntries(HUD_IMAGES, load), loadEntries(HERO_SKILL_SOURCES, atlas),
    loadEntries(ELITE_BODY_IMAGES, load), loadEntries(ELITE_ATTACK_SOURCES, atlas), loadEntries(NEW_RECRUIT_SOURCES, atlas), loadEntries(NEW_RECRUIT_WALK_SOURCES, atlas), loadEntries(HERO_ULTIMATE_IMAGES, load),
  ]);
  return { ...Object.fromEntries(images), troopMotion: Object.fromEntries(motion), hud: Object.fromEntries(hud), heroSkills: Object.fromEntries(skills),
    heroUltimates: Object.fromEntries(ultimates), eliteEnemies: Object.fromEntries([...elite, ...eliteAttacks]), newRecruits: Object.fromEntries(newRecruits), newRecruitWalks: Object.fromEntries(newRecruitWalks) };
}

const heroAttackArt = (hero: HeroSprite, image: AtlasImage): HeroAttackArt => ({
  image, directions: heroAttackAtlases[hero]!.directions,
});

export async function loadBattleArt(load: ImageLoader): Promise<Art> {
  const atlas = createAtlasLoader(load);
  const [art, heroes, troops] = await Promise.all([
    loadBattleBaseArt(load), loadEntries(HERO_ATTACK_SOURCES, atlas), loadEntries(TROOP_ATTACK_SOURCES, atlas),
  ]);
  art.heroAttacks = Object.fromEntries(heroes.map(([hero, image]) => [hero, heroAttackArt(hero, image)]));
  art.troopAttacks = Object.fromEntries(troops);
  return art;
}

/** Web can enter battle with base art. Load only pages for units that have appeared. */
export function streamAttackArt(art: Art, load: ImageLoader) {
  const heroes = new Map(HERO_ATTACK_SOURCES), troops = new Map(TROOP_ATTACK_SOURCES);
  const loadAtlas = createAtlasLoader(load);
  const heroArt = art.heroAttacks ??= {};
  const troopArt = art.troopAttacks ??= {};
  // The renderer already handles a missing atlas; a failed enhancement must not stop a match.
  return (units: readonly Pick<Soldier, 'hero' | 'team' | 'troop'>[]) => {
    for (const unit of units) {
      if (unit.hero) {
        const path = heroes.get(unit.hero);
        if (!path) continue;
        const { hero } = unit;
        heroes.delete(hero);
        void loadAtlas(path).then(image => { heroArt[hero] = heroAttackArt(hero, image); }, () => {});
      } else {
        const key = `${unit.team}-${unit.troop}` as const;
        const path = troops.get(key);
        if (!path) continue;
        troops.delete(key);
        void loadAtlas(path).then(image => { troopArt[key] = image; }, () => {});
      }
    }
  };
}
