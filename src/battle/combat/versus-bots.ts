import type { HeroSprite } from '../catalog.ts';
import { drawGenerals } from './heroes.ts';
import { HERO_CARD_ACTIONS, HERO_QUALITY, HERO_REFRESH_COST, LORD_UPGRADE_COST } from './player-progression.ts';
import type { PlayerProgression, ProgressionAction } from './player-progression.ts';

export type VersusBot = Readonly<{
  id: string;
  name: string;
  seed: number;
  thinkEvery: number;
  expandThrough: number;
  favorite: HeroSprite;
}>;

export function botRandom(seed: number) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
}

const NAME_STARTS = ['江东', '城南', '青禾', '云中', '北巷', '关外', '西凉', '石桥', '南山', '长安'];
const NAME_ENDS = ['小将', '听风', '铁匠', '小鱼', '飞羽', '旅人', '阿策', '小刀', '半盏茶', '慢半拍'];

export const VERSUS_BOTS: readonly VersusBot[] = Array.from({ length: 100 }, (_, index) => {
  const serial = String(index + 1).padStart(3, '0');
  const seed = Math.imul(index + 1, 0x9e3779b1) >>> 0;
  return {
    id: `bot-${serial}`, name: NAME_STARTS[Math.floor(index / NAME_ENDS.length)] + NAME_ENDS[index % NAME_ENDS.length], seed,
    thinkEvery: .42 + (index % 8) * .17, expandThrough: 1 + index % 4,
    favorite: drawGenerals(1, botRandom(seed ^ 0x6d2b79f5))[0].hero,
  };
});

export function matchVersusBot(random: () => number, previous?: VersusBot) {
  const pool = previous ? VERSUS_BOTS.filter(bot => bot.id !== previous.id) : VERSUS_BOTS;
  return pool[Math.floor(random() * pool.length)];
}

const QUALITY = { green: 0, blue: 1, purple: 2, orange: 3 } as const;
type DecisionState = Pick<PlayerProgression, 'cards' | 'coins' | 'lordLevel' | 'emptySlot' | 'canUpgrade' | 'canRefresh'>;

/** A local opponent emits the same actions as a player; it never grants or modifies gold or units. */
export function chooseBotAction(bot: VersusBot, side: DecisionState): ProgressionAction | undefined {
  if (side.cards.length) {
    const score = (card: DecisionState['cards'][number]) =>
      (card.kind === 'recruit' ? 100 : 0) + (card.hero === bot.favorite ? 12 : 0) + QUALITY[HERO_QUALITY[card.hero]] * 4 + card.level;
    const best = side.cards.reduce((idx, card, i) => score(card) > score(side.cards[idx]) ? i : idx, 0);
    return HERO_CARD_ACTIONS[best];
  }
  if (side.emptySlot) return side.coins >= HERO_REFRESH_COST ? 'refresh-heroes' : undefined;
  if (side.canUpgrade && (side.lordLevel <= bot.expandThrough || !side.canRefresh || side.coins >= LORD_UPGRADE_COST)) {
    return side.coins >= LORD_UPGRADE_COST ? 'upgrade-lord' : undefined;
  }
  if (side.canRefresh && side.coins >= HERO_REFRESH_COST) return 'refresh-heroes';
}
