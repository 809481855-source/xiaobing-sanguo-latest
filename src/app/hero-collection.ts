import { HERO_NAMES } from '../battle/catalog.ts';
import type { HeroSprite } from '../battle/catalog.ts';
import { isStoryChapterId } from '../story/history.ts';
import type { StoryChapterId } from '../story/history.ts';
import { STANDARD_HERO_POOL } from '../battle/combat/heroes.ts';

export const HERO_COLLECTION_SAVE_KEY = 'xiaobing.heroes.v1';
export const MAX_LINEUP_HEROES = 5;
export const ALL_HEROES = Object.keys(HERO_NAMES) as HeroSprite[];

export type HeroCollectionSave = Readonly<{ version: 1; recruited: readonly HeroSprite[]; lineup: readonly HeroSprite[]; visitedStory?: readonly StoryChapterId[] }>;
export type HeroCollectionStorage = { load(): unknown; save(value: HeroCollectionSave): void };
export type LineupEdit = 'changed' | 'locked' | 'min' | 'max';

const isHero = (id: unknown): id is HeroSprite => typeof id === 'string' && Object.prototype.hasOwnProperty.call(HERO_NAMES, id);
const heroIds = (ids: unknown) => Array.isArray(ids) ? [...new Set(ids.filter(isHero))] : [];
const isStandard = (hero: HeroSprite) => STANDARD_HERO_POOL.includes(hero);

export class HeroCollection {
  private readonly unlocked: HeroSprite[];
  private selected: HeroSprite[];
  private readonly visits = new Set<StoryChapterId>();

  constructor(saved?: unknown, legacyRecruited: readonly HeroSprite[] = []) {
    const record = typeof saved === 'object' && saved !== null ? saved as Partial<HeroCollectionSave> : undefined;
    const valid = record?.version === 1 ? record : undefined;
    this.unlocked = heroIds([...heroIds(valid?.recruited), ...legacyRecruited]).filter(hero => !isStandard(hero));
    if (Array.isArray(valid?.visitedStory)) for (const id of valid.visitedStory) if (isStoryChapterId(id)) this.visits.add(id);
    const savedLineup = heroIds(valid?.lineup).filter(hero => this.owns(hero)).slice(0, MAX_LINEUP_HEROES);
    // Only a save without a lineup gets this migration default. A later Story
    // recruitment writes the existing selection unchanged, even for a new player.
    this.selected = savedLineup.length ? savedLineup : [...this.unlocked, ...STANDARD_HERO_POOL].slice(0, MAX_LINEUP_HEROES);
  }

  get recruited(): readonly HeroSprite[] { return this.unlocked; }
  get lineup(): readonly HeroSprite[] { return this.selected; }
  owns(hero: HeroSprite) { return isStandard(hero) || this.unlocked.includes(hero); }

  unlock(hero: HeroSprite) {
    if (!isHero(hero) || this.owns(hero)) return false;
    this.unlocked.push(hero);
    return true;
  }

  toggle(hero: HeroSprite): LineupEdit {
    if (!this.owns(hero)) return 'locked';
    if (this.selected.includes(hero)) {
      if (this.selected.length === 1) return 'min';
      this.selected = this.selected.filter(id => id !== hero);
    } else {
      if (this.selected.length >= MAX_LINEUP_HEROES) return 'max';
      this.selected = [...this.selected, hero];
    }
    return 'changed';
  }

  visited(id: StoryChapterId) { return this.visits.has(id); }
  visit(id: StoryChapterId) {
    if (this.visits.has(id)) return false;
    this.visits.add(id);
    return true;
  }

  snapshot(): HeroCollectionSave {
    return { version: 1, recruited: [...this.unlocked], lineup: [...this.selected],
      ...(this.visits.size ? { visitedStory: [...this.visits] } : {}) };
  }
}
