import { canAutoTarget } from './auto-target.ts';
import { GENERAL_SLOTS } from '../catalog.ts';
import { canEngage } from './airborne.ts';
import type { Team } from '../catalog.ts';
import { ARENA } from './config.ts';
import type { CombatBoard, Soldier } from './model.ts';

/** Enemies in the cart's defense zone are urgent, independent of their troop/hero class. */
export function towerThreats(board: Pick<CombatBoard, 'teams' | 'carts' | 'level'>, team: Team, arena = ARENA): Soldier[] {
  const cart = board.carts[team];
  if (!cart?.hp || board.level) return [];
  const opposing = team === 'ally' ? 'enemy' : 'ally';
  const d2 = (unit: Soldier) => (unit.x - cart.x) ** 2 + (unit.y - cart.y) ** 2;
  return board.teams[opposing].filter(unit => {
    if (!unit.hp || !canAutoTarget(unit) || unit.entry?.airdrop || (unit.entry && (unit.x < arena.left || unit.x > arena.right || unit.y < arena.top || unit.y > arena.bottom))) return false;
    const distance = d2(unit);
    const attackReach = unit.radius + unit.stats.reach + cart.radius + 30;
    return distance <= 260 ** 2 || (unit.targetId === cart.id && distance <= attackReach ** 2);
  }).sort((a, b) => {
    const aAttacking = a.targetId === cart.id && a.swingAt !== undefined;
    const bAttacking = b.targetId === cart.id && b.swingAt !== undefined;
    return Number(bAttacking) - Number(aAttacking) || d2(a) - d2(b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  });
}

/** Local defenders still block a unit that has passed the formation line. */
export function towerFrontlineBlockers(board: CombatBoard, unit: Soldier, arena = ARENA): Soldier[] | undefined {
  if (board.level || unit.hero) return undefined;
  const defender = unit.team === 'ally' ? 'enemy' : 'ally';
  const cart = board.carts[defender];
  if (!cart?.hp) return undefined;
  const line = GENERAL_SLOTS.filter(slot => slot.team === defender).reduce((y, slot) =>
    defender === 'ally' ? Math.max(y, slot.y) : Math.min(y, slot.y), defender === 'ally' ? -Infinity : Infinity);
  if (defender === 'ally' ? unit.y < line : unit.y > line) return undefined;
  return board.teams[defender].filter(enemy => enemy.hp && canEngage(unit, enemy) &&
    (!enemy.entry || (!enemy.entry.airdrop && enemy.x >= arena.left && enemy.x <= arena.right && enemy.y >= arena.top && enemy.y <= arena.bottom)) &&
    (enemy.x - unit.x) ** 2 + (enemy.y - unit.y) ** 2 <= (unit.radius + enemy.radius + 150) ** 2);
}

/** Passing the defending formation opens the cart only when no nearby defender can intercept. */
export function towerBreachTarget(board: CombatBoard, unit: Soldier, arena = ARENA) {
  const blockers = towerFrontlineBlockers(board, unit, arena);
  if (!blockers || blockers.length) return undefined;
  return board.carts[unit.team === 'ally' ? 'enemy' : 'ally'];
}
