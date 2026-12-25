import { canAutoTarget } from './auto-target.ts';
import type { ARENA } from './config.ts';
import { aboveGround } from './airborne.ts';
import { hitY } from './damage.ts';
import type { Damage, Direction, HeroSkillInterceptor, Pos, Soldier, Target } from './model.ts';
import type { BattleRoster } from './roster.ts';

export const SCIENTIST_BLINK = {
  first: 4.2, cooldown: 8,
  leave: .30, exit: 1.62, lunge: 1.76, hit: 1.86,
  rewind: 2.16, home: 2.46, end: 2.94,
  strikePadding: 20, landingPadding: 10, relockDelay: .30,
} as const;
const EPSILON = 1e-8;
const LANDING_ANGLES = [0, 30, -30, 55, -55, 67, -67, 76, -76] as const;
const VERTICAL_LANDING_ANGLES = [42, -42, 0, 55, -55, 67, -67, 76, -76] as const;

export type ScientistCast = {
  at: number;
  origin: Pos;
  landing: Pos;
  targetId: string;
  targetEntry?: number;
  direction: Direction;
  movedOut: boolean;
  movedHome: boolean;
  triedStrike: boolean;
  releaseAt?: number;
  contact?: Pos;
};

type Board = Pick<BattleRoster, 'teams' | 'carts' | 'entities'>;
const directionTo = (a: Pos, b: Pos, fallback: Direction = { dirX: 0, dirY: 1 }): Direction => {
  const dx = b.x - a.x, dy = b.y - a.y, length = Math.hypot(dx, dy);
  return length > EPSILON ? { dirX: dx / length, dirY: dy / length } : fallback;
};
const gap = (a: Pos, b: Pos) => Math.hypot(a.x - b.x, a.y - b.y);
const foeTeam = (caster: Soldier) => caster.team === 'ally' ? 'enemy' : 'ally';
const isRecruit = (caster: Soldier) => caster.hero === 'hero-scientist' && !caster.storyBossForm;
const livingTarget = (target: Target | undefined, caster: Soldier): target is Soldier => !!target?.hp &&
  target.kind === 'soldier' && target.team === foeTeam(caster) && (!!target.hero || isRecruit(caster)) && !target.entry?.airdrop && !aboveGround(target);

/** Behind the hero's current facing, not "screen up". Stay behind even if the first slot is blocked. */
export function scientistLanding(boss: Soldier, hero: Soldier, board: Board, arena: typeof ARENA): Pos | undefined {
  const forward = hero.targetId ? directionTo({ x: 0, y: 0 }, { x: hero.aimX, y: hero.aimY }, directionTo(hero, boss))
    : directionTo(hero, boss);
  const step = boss.radius + hero.radius + SCIENTIST_BLINK.landingPadding;
  // A straight vertical blink hides the small hero under the boss sprite. Favor the
  // rear shoulder on vertical approaches without crossing into the front half-plane.
  for (const degrees of Math.abs(forward.dirY) > .84 ? VERTICAL_LANDING_ANGLES : LANDING_ANGLES) {
    const a = degrees * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
    const spot = { x: hero.x - step * (forward.dirX * c - forward.dirY * s),
      y: hero.y - step * (forward.dirX * s + forward.dirY * c) };
    // Feet must fit the battlefield; leave room for the large sprite at side edges.
    if (spot.x < arena.left + 14 || spot.x > arena.right - 14 || spot.y < arena.top || spot.y > arena.bottom - 7) continue;
    const team = foeTeam(boss), cart = board.carts[team];
    if (cart?.hp && gap(cart, spot) < cart.radius + boss.radius - 5) continue;
    if (board.teams[team].some(other => other !== hero && livingTarget(other, boss) && gap(other, spot) < boss.radius + other.radius + 4)) continue;
    return spot;
  }
}

const lockedTarget = (board: Board, cast: ScientistCast, caster: Soldier) => {
  const target = board.entities.get(cast.targetId);
  return livingTarget(target, caster) && target.enteredAt === cast.targetEntry ? target : undefined;
};

/** Story also ticks this during casts that temporarily take over the doctor. */
export function refreshScientistTargetLock(boss: Soldier, time: number) {
  const until = boss.scientistUntargetableUntil;
  if (until !== undefined && (!boss.hp || time + EPSILON >= until)) boss.scientistUntargetableUntil = undefined;
}

export class ScientistBlink {
  private readyAt = Infinity;
  beginForm(time: number) { this.readyAt = time + SCIENTIST_BLINK.first; }

  prepare(boss: Soldier, time: number, board: Board, arena: typeof ARENA) {
    refreshScientistTargetLock(boss, time);
    if (!boss.hp) { boss.scientistCast = undefined; return; }
    const active = boss.scientistCast;
    if (!active) {
      if (time + EPSILON < this.readyAt) return;
      const targets = board.teams[foeTeam(boss)].filter(unit => livingTarget(unit, boss) && canAutoTarget(unit) &&
        (!isRecruit(boss) || gap(unit, boss) <= 435));
      targets.sort((a, b) => Number(!!b.hero) - Number(!!a.hero) || gap(a, boss) - gap(b, boss));
      for (const target of targets) {
        const landing = scientistLanding(boss, target, board, arena);
        if (!landing) continue;
        boss.scientistCast = { at: time, origin: { x: boss.x, y: boss.y }, landing, targetId: target.id,
          targetEntry: target.enteredAt, direction: directionTo(landing, target), movedOut: false, movedHome: false, triedStrike: false };
        boss.mode = 'idle'; boss.swingAt = undefined; boss.strikeUntil = time; boss.charge = undefined;
        boss.targetId = target.id;
        break;
      }
      return;
    }
    const age = time - active.at;
    if (!active.movedOut && age + EPSILON >= SCIENTIST_BLINK.leave) {
      boss.x = active.landing.x; boss.y = active.landing.y; active.movedOut = true;
      if (boss.storyBossForm && boss.team === 'enemy') {
        // The timer starts on the actual ending tick, not the predicted ending time.
        boss.scientistUntargetableUntil = Infinity;
        for (const foe of board.teams[foeTeam(boss)]) {
          if (foe.targetId === boss.id) { foe.targetId = undefined; foe.swingAt = undefined; }
          if (foe.charge?.targetId === boss.id) foe.charge = undefined;
        }
      }
    }
    if (!active.movedHome && age + EPSILON >= SCIENTIST_BLINK.home) {
      boss.x = active.origin.x; boss.y = active.origin.y; active.movedHome = true;
    }
    if (age + EPSILON >= SCIENTIST_BLINK.end) {
      if (boss.storyBossForm && boss.team === 'enemy') boss.scientistUntargetableUntil = time + SCIENTIST_BLINK.relockDelay;
      boss.scientistCast = undefined;
      boss.targetId = undefined;
      this.readyAt = time + SCIENTIST_BLINK.cooldown;
      return;
    }
    const target = lockedTarget(board, active, boss);
    if (target && !active.triedStrike && active.movedOut) active.direction = directionTo(boss, target, active.direction);
    const aim = !active.movedOut || active.movedHome ? (target ? directionTo(boss, target) : { dirX: 0, dirY: 1 }) : active.direction;
    boss.aimX = aim.dirX; boss.aimY = aim.dirY;
  }

  strike(boss: Soldier, time: number, board: Board, intercept?: HeroSkillInterceptor): Damage | undefined {
    const cast = boss.scientistCast;
    if (!boss.hp || !cast || cast.triedStrike || !cast.movedOut || cast.movedHome || time - cast.at + EPSILON < SCIENTIST_BLINK.hit) return;
    cast.triedStrike = true;
    const target = lockedTarget(board, cast, boss);
    if (!target || gap(boss, target) > boss.radius + target.radius + SCIENTIST_BLINK.strikePadding) return;
    if (intercept?.(boss.team, { x: boss.x, y: hitY(boss) })) return;
    cast.releaseAt = time;
    cast.contact = { x: target.x - cast.direction.dirX * 6, y: hitY(target) - cast.direction.dirY * 4 };
    return { target, kind: 'scientist-strike', team: boss.team, amount: boss.stats.damage, direction: cast.direction };
  }
}
