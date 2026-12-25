import { ARENA } from './config.ts';
import { canEngage } from './airborne.ts';
import type { Team } from '../catalog.ts';
import type { SoldierGrid } from './soldier-grid.ts';
import type { TargetTier } from './targeting.ts';
import type { CombatBoard, Soldier } from './model.ts';
import { towerBreachTarget, towerFrontlineBlockers, towerThreats } from './tower-defense.ts';
import { distance2, enemyTier, inArena, nearbyOpponent, reach } from './targeting.ts';

/** Melee troops reserve a small number of places per enemy; ranged units and heroes keep their rules. */
const MAX_MELEE_PER_TARGET = 2;
const OCCUPIED_PENALTY = 100 * 100;
type MovementSnapshot = {
  readonly grid?: SoldierGrid;
  readonly threats: Readonly<Record<Team, readonly Soldier[]>>;
  readonly priorities: Readonly<Record<Team, TargetTier | undefined>>;
};
export function squadAssignments(board: CombatBoard, arena = ARENA, snapshot?: MovementSnapshot) {
  const result = new Map<Soldier, Soldier | undefined>();
  for (const team of ['ally', 'enemy'] as const) {
    if (board.level) continue;
    const threats = snapshot?.threats[team] ?? towerThreats(board, team, arena);
    if (!threats.length && (snapshot ? snapshot.priorities[team] : enemyTier(board, team)) !== 'troop') continue;
    const opponents = board.teams[team === 'ally' ? 'enemy' : 'ally'].filter(target =>
      target.hp > 0 && !target.hero && (!target.entry || inArena(target, arena)));
    if (!opponents.length) continue;
    const attackers = board.teams[team].filter(unit => unit.hp > 0 && !unit.hero && !unit.anchored &&
      unit.stats.weapon.kind === 'melee' && !unit.entry && !unit.knockback &&
      (threats.length > 0 || !towerBreachTarget(board, unit, arena)) && opponents.some(target => canEngage(unit, target)));
    const pools = new Map(attackers.map(unit => {
      const eligibleThreats = threats.filter(target => canEngage(unit, target));
      const blockers = eligibleThreats.length ? undefined : towerFrontlineBlockers(board, unit, arena);
      const current = unit.targetId ? board.entities.get(unit.targetId) : undefined;
      const dueling = current?.kind === 'soldier' && current.hp > 0 &&
        (unit.swingAt !== undefined || distance2(unit, current) <= (reach(unit, current) + .01) ** 2);
      const close = eligibleThreats.length || dueling ? undefined : nearbyOpponent(board, unit, Math.min(unit.stats.reach, 42), undefined, snapshot?.grid);
      const local = close?.hero ? [close] : undefined;
      return [unit, (local ?? (blockers?.length ? blockers : eligibleThreats.length ? eligibleThreats : opponents)).filter(target => canEngage(unit, target))] as const;
    }));
    // Already committed attacks retain their target; combine the pool's range/priority scans.
    const priority = new Map(attackers.map(unit => {
      const target = unit.targetId ? board.entities.get(unit.targetId) : undefined;
      let existing = false, committed = false, nearby = false, distance = Infinity;
      for (const enemy of pools.get(unit)!) {
        const d = distance2(unit, enemy);
        distance = Math.min(distance, d);
        const contact = d <= (reach(unit, enemy) + .01) ** 2;
        if (contact) nearby = true;
        if (enemy.id === unit.targetId) existing = true;
        if (enemy === target && target.hp && (contact || unit.swingAt !== undefined || unit.charge?.targetId === target.id)) committed = true;
      }
      return [unit, { committed, keepLock: existing && (committed || !nearby), distance }] as const;
    }));
    attackers.sort((a, b) => Number(priority.get(b)!.committed) - Number(priority.get(a)!.committed) ||
      priority.get(a)!.distance - priority.get(b)!.distance || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const reserved = new Map<string, number>();
    for (const unit of attackers) {
      let best: Soldier | undefined, bestScore = Infinity;
      const plan = priority.get(unit)!;
      for (const candidate of pools.get(unit)!) {
        const count = reserved.get(candidate.id) ?? 0;
        if (count >= MAX_MELEE_PER_TARGET) continue;
        const committed = plan.keepLock && unit.targetId === candidate.id &&
          (!threats.length || plan.committed || candidate === threats[0]);
        const score = committed ? -1 : distance2(unit, candidate) + count * OCCUPIED_PENALTY +
          (threats.length ? threats.indexOf(candidate) * 4000 : 0);
        if (score < bestScore || (score === bestScore && best && candidate.id < best.id)) { best = candidate; bestScore = score; }
      }
      result.set(unit, best);
      if (best) reserved.set(best.id, (reserved.get(best.id) ?? 0) + 1);
    }
  }
  return result;
}

/** Waiting units take a stable side/rear staging position, never a shortcut to the cart. */
export function squadStagingPoint(unit: Soldier, enemies: readonly Soldier[]) {
  let closest: Soldier | undefined, best = Infinity;
  for (const enemy of enemies) {
    if (!enemy.hp || enemy.entry) continue;
    const d = distance2(unit, enemy);
    if (d < best) { best = d; closest = enemy; }
  }
  if (!closest) return undefined;
  let hash = 0;
  for (const char of unit.id) hash = (Math.imul(hash, 31) + char.charCodeAt(0)) >>> 0;
  const side = hash % 2 ? 1 : -1;
  return { x: closest.x + side * (90 + (hash % 3) * 24),
    y: closest.y + (unit.team === 'ally' ? 1 : -1) * (95 + (hash % 2) * 26) };
}

const FLANK = { maxLookAhead: 105, clearBeforeTarget: 10, sideClearance: 18, edgeBlend: 24, lateralBias: 1.15 } as const;

function ramp(distance: number) {
  const p = Math.min(1, Math.max(0, distance / FLANK.edgeBlend));
  return p * p * (3 - 2 * p);
}

/** Blend around the blocker instead of flipping from a full sidestep to direct pursuit at the corridor edge. */
export function squadFlankDirection(unit: Soldier, target: Soldier, allies: readonly Soldier[]) {
  const dx = target.x - unit.x, dy = target.y - unit.y;
  const length = Math.hypot(dx, dy);
  const approach = ramp(length - reach(unit, target) - 20);
  if (!approach) return undefined;
  const ux = dx / length, uy = dy / length;
  const ahead = Math.min(length - FLANK.clearBeforeTarget, FLANK.maxLookAhead);
  let strongest = 0;
  for (const other of allies) {
    if (other === unit || !other.hp || other.hero || other.entry || other.knockback || !!unit.airborne !== !!other.airborne ||
        other.stats.weapon.kind !== 'melee' || !other.targetId) continue;
    const ox = other.x - unit.x, oy = other.y - unit.y;
    const along = ox * ux + oy * uy;
    if (along <= 0 || along >= ahead) continue;
    const across = Math.abs(ox * -uy + oy * ux);
    const slack = unit.radius + other.radius + FLANK.sideClearance - across;
    if (slack <= 0) continue;
    strongest = Math.max(strongest, ramp(slack) * ramp(along) * ramp(ahead - along));
  }
  if (!strongest) return undefined;
  let hash = 0;
  for (const char of unit.id) hash = (Math.imul(hash, 31) + char.charCodeAt(0)) >>> 0;
  const side = hash % 2 ? 1 : -1;
  const bias = side * FLANK.lateralBias * strongest * approach;
  const scale = 1 / Math.sqrt(1 + bias * bias);
  return { x: (ux - uy * bias) * scale, y: (uy + ux * bias) * scale };
}
