import { airborneLift, aboveGround } from './airborne.ts';
import { BRAWLER_BODY, BRAWLER_BOSS_TROOP_DAMAGE, brawlerPunchOrigin } from './brawler-punch.ts';
import { hitY } from './damage.ts';
import { GENERAL_SCALE, HERO_BODY_HEIGHT } from '../hero-attack-atlas.ts';
import type { CombatBoard, Damage, Direction, HeroSkillInterceptor, Pos, Soldier, Target } from './model.ts';

export const BRAWLER_FIST_FLIGHT = .055;
export const BRAWLER_FIST_LIFE = .26;
const EPS = 1e-8;
export type BrawlerFist = {
  origin: Pos; contact: Pos; aim: Direction; at: number; arrivesAt: number; targetId: string;
  team: Soldier['team']; amount: number; boss: boolean; resolved?: boolean;
};

function targetPoint(target: Target, time: number): Pos {
  return { x: target.x, y: hitY(target) - (target.kind === 'soldier' ? airborneLift(target, time) : 0) };
}

export function releaseBrawlerFist(unit: Soldier, target: Target, at: number, aim: Direction): BrawlerFist {
  const boss = !!unit.storyBossForm;
  const scale = (boss ? 2 : 1) * GENERAL_SCALE * HERO_BODY_HEIGHT / BRAWLER_BODY.height;
  const origin = brawlerPunchOrigin(unit, aim, scale);
  const contact = targetPoint(target, at);
  const dx = contact.x - origin.x, dy = contact.y - origin.y;
  const length = Math.hypot(dx, dy);
  const travels = length > EPS && dx * aim.dirX + dy * aim.dirY >= 0;
  const direction = travels ? { dirX: dx / length, dirY: dy / length } : aim;
  // If the foe is already inside the extended fist, contact is immediate. Do not fly backwards through the actor.
  return { origin: travels ? origin : contact, contact, aim: direction, targetId: target.id, team: unit.team, amount: boss && target.kind === 'soldier' && !target.hero
      ? Math.max(unit.stats.damage, BRAWLER_BOSS_TROOP_DAMAGE) : unit.stats.damage,
    at, arrivesAt: travels ? at + BRAWLER_FIST_FLIGHT : at, boss };
}

export function brawlerFistPoint(fist: BrawlerFist, time: number): Pos {
  const p = Math.max(0, Math.min(1, (time - fist.at) / BRAWLER_FIST_FLIGHT));
  const travel = 1 - (1 - p) ** 2;
  return { x: fist.origin.x + (fist.contact.x - fist.origin.x) * travel,
    y: fist.origin.y + (fist.contact.y - fist.origin.y) * travel };
}

/** The actual fist reaches a fixed contact; a dead, airborne or dodging target never shows a hit. */
export function advanceBrawlerFists(fists: BrawlerFist[], board: CombatBoard, time: number, damage: Damage[], intercept?: HeroSkillInterceptor) {
  let kept = 0;
  for (const fist of fists) {
    if (time >= fist.at + BRAWLER_FIST_LIFE) continue;
    if (!fist.resolved) {
      if (intercept?.(fist.team, brawlerFistPoint(fist, time))) continue;
      if (time + EPS >= fist.arrivesAt) {
        fist.resolved = true;
        const target = board.entities.get(fist.targetId);
        if (target?.hp && target.team !== fist.team &&
            (target.kind !== 'soldier' || (!aboveGround(target) && !target.entry?.airdrop))) {
          const p = targetPoint(target, time);
          if (Math.hypot(p.x - fist.contact.x, p.y - fist.contact.y) <= target.radius + 8) {
            damage.push({ target, amount: fist.amount, kind: 'melee', team: fist.team, direction: fist.aim, brawlerPunch: true });
          }
        }
      }
    }
    fists[kept++] = fist;
  }
  fists.length = kept;
}
