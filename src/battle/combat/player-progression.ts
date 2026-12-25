import type { HeroSprite, Team } from '../catalog.ts';
import { GENERAL_SLOTS } from '../catalog.ts';
import { HERO_TROOPS, STANDARD_HERO_POOL } from './heroes.ts';
import type { CombatSetup, SoldierDeath } from './model.ts';
import type { BattleRoster } from './roster.ts';

export const SLOT_UNLOCK_ORDER = [3, 2, 4, 1, 5] as const;
export type SlotUnlock = Readonly<{ at: number; slotNumber: typeof SLOT_UNLOCK_ORDER[number] }>;
export const LORD_UPGRADE_COST = 50;
export const HERO_REFRESH_COST = 30;
export const STARTING_GOLD = 30;
export const MAX_HERO_LEVEL = 5;
export const HERO_QUALITY = {
  'hero-liu-bei': 'blue', 'hero-cao-cao': 'purple', 'hero-zhuge-liang': 'orange',
  'hero-guan-yu': 'purple', 'hero-zhang-fei': 'green', 'hero-lu-bu': 'orange',
  'hero-diao-chan': 'blue', 'hero-sima-yi': 'purple', 'hero-zhou-yu': 'blue',
  'hero-scientist': 'purple',
  'hero-brawler': 'purple',
} as const satisfies Record<HeroSprite, 'green' | 'blue' | 'purple' | 'orange'>;
export function usesProgression(setup: CombatSetup, team: Team) {
  return team === 'ally' ? !!setup.playerProgression : !!setup.enemyProgression;
}
export const HERO_CARD_ACTIONS = ['hero-card-1', 'hero-card-2', 'hero-card-3'] as const;
export type ProgressionAction = 'upgrade-lord' | 'refresh-heroes' | typeof HERO_CARD_ACTIONS[number];
export type HeroCard = { kind: 'recruit' | 'upgrade'; hero: HeroSprite; level: number; slotId: string };

/** One actual drop determines both wallet credit and the number of sprites. */
function goldForKill(death: SoldierDeath) {
  let hash = 2166136261;
  for (const char of `${death.id}:${death.at}`) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return 1 + (hash >>> 30);
}

export class PlayerProgression {
  coins = STARTING_GOLD;
  lordLevel: number;
  cards: readonly HeroCard[] = [];
  private readonly unlockEvents: SlotUnlock[] = [];
  get slotUnlocks(): readonly SlotUnlock[] { return this.unlockEvents; }
  // Separate draft RNG: opening the overlay must not change the combat random stream.
  private readonly cardRandom: () => number;
  private readonly slots: typeof GENERAL_SLOTS;

  private readonly roster: BattleRoster;
  private readonly heroPool: readonly HeroSprite[];
  readonly team: Team;

  constructor(roster: BattleRoster, seed: number, team: Team, bonusHeroes: readonly HeroSprite[] = [],
    heroPool?: readonly HeroSprite[]) {
    this.roster = roster;
    this.heroPool = heroPool ? [...heroPool]
      : bonusHeroes.length ? [...new Set([...STANDARD_HERO_POOL, ...bonusHeroes])] : STANDARD_HERO_POOL;
    this.team = team;
    this.slots = GENERAL_SLOTS.filter(slot => slot.team === team);
    this.lordLevel = roster.commanders?.ally.stats.lordLevel ?? 1;
    let value = (seed * 0x100000000) >>> 0;
    this.cardRandom = () => {
      value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
      return value / 0x100000000;
    };
  }

  collect(deaths: SoldierDeath[], from: number) {
    for (let i = from; i < deaths.length; i++) {
      const death = deaths[i];
      if (death.killer !== this.team || !death.team || death.team === this.team) continue;
      death.coins = goldForKill(death);
      this.coins += death.coins;
    }
  }

  isSlotOpen(number: number) { return SLOT_UNLOCK_ORDER.slice(0, this.lordLevel).some(slot => slot === number); }
  get emptySlot() {
    return SLOT_UNLOCK_ORDER.slice(0, this.lordLevel).map(number => this.slots[number - 1])
      .find(slot => !this.roster.hasGeneral(this.team, slot.id));
  }
  get upgrades(): HeroCard[] {
    return this.roster.teams[this.team].flatMap(unit =>
      unit.hero && (unit.heroLevel ?? 1) < MAX_HERO_LEVEL ?
        [{ kind: 'upgrade', hero: unit.hero, level: (unit.heroLevel ?? 1) + 1, slotId: unit.id }] : []);
  }
  get canUpgrade() { return this.lordLevel < SLOT_UNLOCK_ORDER.length; }
  private get availableRecruits() { return this.heroPool.filter(hero => !this.roster.ownsHero(this.team, hero)); }
  get canRefresh() { return this.upgrades.length > 0 || (!!this.emptySlot && this.heroPool.some(hero => !this.roster.ownsHero(this.team, hero))); }

  act(action: string, time: number) {
    if (!this.roster.carts[this.team]?.hp) return false;
    if (this.cards.length) {
      const index = HERO_CARD_ACTIONS.findIndex(item => item === action);
      const card = this.cards[index];
      if (!card) return false;
      const slot = this.slots.find(slot => slot.id === card.slotId);
      if (!slot || !this.isSlotOpen(slot.number)) return false;
      const success = card.kind === 'recruit' ? this.roster.recruitGeneral(slot, card.hero, HERO_TROOPS[card.hero], time)
        : this.roster.upgradeGeneral(this.team, card.slotId, card.hero, card.level, time);
      if (!success) return false;
      this.cards = [];
      return true;
    }
    if (action === 'upgrade-lord' && this.canUpgrade && this.coins >= LORD_UPGRADE_COST) {
      this.coins -= LORD_UPGRADE_COST;
      this.lordLevel++;
      this.unlockEvents.push({ at: time, slotNumber: SLOT_UNLOCK_ORDER[this.lordLevel - 1] });
      return true;
    }
    if (action !== 'refresh-heroes' || this.coins < HERO_REFRESH_COST) return false;
    const slot = this.emptySlot;
    const recruits: HeroCard[] = slot ? this.availableRecruits.map(hero => ({ kind: 'recruit', hero, level: 1, slotId: slot.id })) : [];
    const upgrades = this.upgrades;
    const cards: HeroCard[] = [];
    const pick = (pool: HeroCard[]) => { if (pool.length) cards.push(pool.splice(Math.floor(this.cardRandom() * pool.length), 1)[0]); };
    pick(recruits);
    pick(upgrades);
    const rest = [...recruits, ...upgrades];
    while (cards.length < HERO_CARD_ACTIONS.length && rest.length) pick(rest);
    if (!cards.length) return false;
    this.coins -= HERO_REFRESH_COST;
    this.cards = cards;
    return true;
  }
}
