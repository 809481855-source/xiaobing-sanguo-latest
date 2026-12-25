import { canAutoTarget } from './auto-target.ts';
import { BRAWLER_PUNCH } from './brawler-punch.ts';
import { DESIGN } from '../catalog.ts';
import { canEngage } from './airborne.ts';
import type { Team } from '../catalog.ts';
import { ARENA, HERO_RANGE_MULTIPLIER, LORD_SKILLS } from './config.ts';
import { inHeroAttackRange } from './hero-attack-range.ts';
import type { SoldierGrid } from './soldier-grid.ts';
import { towerThreats } from './tower-defense.ts';
import type { Body, Cart, CombatBoard, Pos, Soldier, Target } from './model.ts';

type TargetingBoard = Pick<CombatBoard, 'teams' | 'carts' | 'level' | 'heroAttackLines'>;

const other = (team: Team): Team => team === 'ally' ? 'enemy' : 'ally';
export type TargetTier = 'troop' | 'hero' | 'cart';
const tierOf = (target: Target): TargetTier => target.kind === 'cart' ? 'cart' : target.hero ? 'hero' : 'troop';
export const matchesPriority = (target: Target, tier?: TargetTier) => !tier || tierOf(target) === tier;

/** A higher tier blocks lower tiers even if the attacker cannot reach it yet. */
export function enemyTier(board: TargetingBoard, team: Team, attacker?: Soldier): TargetTier | undefined {
  if (board.level) return undefined; // Only the inactive scripted prototype keeps its original siege rules.
  let tier: TargetTier = 'cart';
  for (const unit of board.teams[other(team)]) {
    if (!unit.hp || !canAutoTarget(unit) || (attacker && !canEngage(attacker, unit))) continue;
    if (!unit.hero) return 'troop';
    tier = 'hero';
  }
  return tier;
}
export const distance2 = (a: Pos, b: Pos) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
const BATTLEFIELD_REACH = Math.hypot(DESIGN.width, DESIGN.height);
export const reach = (unit: Soldier, target: Target) =>
  (unit.radius + unit.stats.reach + target.radius) * (unit.hero ? HERO_RANGE_MULTIPLIER : 1);

/** Keep ordinary range as the hero's preferred zone, but let every slot join the fight. */
export const attackReach = (board: Pick<CombatBoard, 'level'>, unit: Soldier, target: Target) =>
  unit.hero === 'hero-brawler' ? (unit.storyBossForm ? BRAWLER_PUNCH.bossReach : BRAWLER_PUNCH.reach)
    : unit.hero && !board.level ? BATTLEFIELD_REACH : reach(unit, target);

export const inArena = ({ x, y, entry }: Pos & { entry?: Soldier['entry'] }, arena = ARENA) =>
  !entry?.airdrop && x >= arena.left && x <= arena.right && y >= arena.top && y <= arena.bottom;

/** A unit still approaching from the entrance only becomes a hero skill target once it reaches the arena. */
export const inHeroSkillField = (target: Target, arena = ARENA) => target.kind === 'cart' || !target.entry || inArena(target, arena);

function nearestSoldier(board: TargetingBoard, origin: Body, within?: (target: Soldier) => boolean, includeArrivals = false, arena = ARENA): Soldier | undefined {
  let closest: Soldier | undefined;
  let bestDistance = Infinity;
  for (const candidate of board.teams[other(origin.team)]) {
    if (!candidate.hp || (candidate.entry && !(includeArrivals && inArena(candidate, arena))) || (within && !within(candidate))) continue;
    const dist = distance2(origin, candidate);
    if (dist < bestDistance || (dist === bestDistance && closest && candidate.id < closest.id)) {
      closest = candidate;
      bestDistance = dist;
    }
  }
  return closest;
}

/** Local interception can engage units already on the field, even before they reach their formation. */
export function nearbyOpponent(board: TargetingBoard, unit: Soldier, edgeReach: number, tier?: TargetTier, grid?: SoldierGrid) {
  let closest: Soldier | undefined;
  let best = Infinity;
  const eligible = (candidate: Soldier) => {
    if (candidate.team === unit.team || !candidate.hp || !canEngage(unit, candidate) || (candidate.entry && !inArena(candidate)) || !matchesPriority(candidate, tier)) return;
    const d = distance2(unit, candidate);
    if (d <= (unit.radius + candidate.radius + edgeReach + .01) ** 2 &&
        (d < best || (d === best && closest && candidate.id < closest.id))) { closest = candidate; best = d; }
  };
  if (grid) for (const i of grid.nearby(unit.x, unit.y, unit.radius + grid.maxRadius + edgeReach + .01)) eligible(grid.units[i]);
  else for (const candidate of board.teams[other(unit.team)]) eligible(candidate);
  return closest;
}

/** Within the required tier, a nearby enemy overrides a distant lock. */
export function generalTarget(board: TargetingBoard, unit: Soldier, arena = ARENA, tier = enemyTier(board, unit.team, unit)): Target | undefined {
  const enemy = other(unit.team);
  const threats = towerThreats(board, unit.team, arena).filter(candidate =>
    canEngage(unit, candidate) && inHeroAttackRange(board, unit, candidate) && distance2(unit, candidate) <= attackReach(board, unit, candidate) ** 2);
  if (threats.length) {
    const cart = board.carts[unit.team];
    const attacking = threats.filter(candidate => candidate.targetId === cart?.id && candidate.swingAt !== undefined);
    return (attacking.length ? attacking : threats).reduce((best, candidate) =>
      distance2(unit, candidate) < distance2(unit, best) ? candidate : best);
  }
  let best: Soldier | undefined;
  let bestRank = Infinity, bestDistance = Infinity;
  let bestLocal = false;
  for (const candidate of board.teams[enemy]) {
    const rank = candidate.hero ? 1 : 0;
    if (rank > bestRank || !candidate.hp || !canEngage(unit, candidate) || !matchesPriority(candidate, tier) ||
        !inHeroSkillField(candidate, arena) || !inHeroAttackRange(board, unit, candidate)) continue;
    const distance = distance2(unit, candidate);
    if (distance > attackReach(board, unit, candidate) ** 2) continue;
    const local = distance <= reach(unit, candidate) ** 2;
    const locked = candidate.id === unit.targetId;
    const nearer = distance < bestDistance || (distance === bestDistance && best && candidate.id < best.id);
    const preferred = local !== bestLocal ? local : locked || (best?.id !== unit.targetId && nearer);
    if (!best || rank < bestRank || preferred) {
      best = candidate;
      bestRank = rank;
      bestDistance = distance;
      bestLocal = local;
    }
  }
  if (best) return best;
  const cart = board.carts[enemy];
  if (!cart?.hp || !matchesPriority(cart, tier)) return undefined;
  return distance2(unit, cart) <= attackReach(board, unit, cart) ** 2 ? cart : undefined;
}

export function soldierTarget(board: TargetingBoard, unit: Soldier, tier = enemyTier(board, unit.team, unit)): Target | undefined {
  const enemyCart = board.carts[other(unit.team)];
  if (tier) {
    if (tier === 'cart') return enemyCart?.hp ? enemyCart : undefined;
    return nearestSoldier(board, unit, candidate => canEngage(unit, candidate) && matchesPriority(candidate, tier), true);
  }
  if (unit.raidLane !== undefined && enemyCart?.hp) return enemyCart;
  if (unit.recruitedAt !== undefined && enemyCart?.hp) {
    if (distance2(unit, enemyCart) <= reach(unit, enemyCart) ** 2) return enemyCart;
    return nearestSoldier(board, unit, candidate => canEngage(unit, candidate) && distance2(unit, candidate) <= 300 ** 2) ?? enemyCart;
  }
  return nearestSoldier(board, unit, candidate => canEngage(unit, candidate)) ?? (enemyCart?.hp ? enemyCart : undefined);
}

export function inCannonRange(cart: Cart, target: Target) {
  if (!cart.hp || !cart.cannon || !target.hp || !canAutoTarget(target) || target.team === cart.team) return false;
  return distance2(cart, target) <= (cart.radius + cart.cannon.stats.reach + target.radius) ** 2;
}

export function canAimCannon(cart: Cart, target: Target, arena?: typeof ARENA) {
  if (!arena) return inCannonRange(cart, target);
  return Boolean(cart.hp && cart.cannon && target.hp && canAutoTarget(target) && target.team !== cart.team &&
    (target.kind === 'cart' || !target.entry || inArena(target, arena)) &&
    distance2(cart, target) <= (cart.radius + cart.cannon.stats.reach + target.radius + LORD_SKILLS.cannon.extraReach) ** 2);
}

/** Commanded artillery can reach the frontline, but obeys the same target tiers. */
export function cartTarget(board: TargetingBoard, cart: Cart, tier = enemyTier(board, cart.team), arena?: typeof ARENA): Target | undefined {
  const closest = nearestSoldier(board, cart, target => matchesPriority(target, tier) && inCannonRange(cart, target));
  if (closest) return closest;
  if (arena) {
    const distant = nearestSoldier(board, cart, target => matchesPriority(target, tier) && canAimCannon(cart, target, arena), true, arena);
    if (distant) return distant;
  }
  const enemyCart = board.carts[other(cart.team)];
  if (enemyCart && !board.teams[enemyCart.team].some(unit => unit.hp > 0) && canAimCannon(cart, enemyCart, arena)) return enemyCart;
}
