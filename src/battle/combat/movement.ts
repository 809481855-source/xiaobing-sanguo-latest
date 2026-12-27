import type { Team } from '../catalog.ts';
import { ARENA, CAVALRY_CHARGE as CHARGE, COMBAT_STEP, RECRUIT_ENTRY } from './config.ts';
import { canEngage } from './airborne.ts';
import { knockbackStep } from './cavalry.ts';
import { squadAssignments, squadFlankDirection, squadStagingPoint } from './squad-tactics.ts';
import { separateSoldiers, SoldierGrid } from './soldier-grid.ts';
import { towerBreachTarget, towerFrontlineBlockers, towerThreats } from './tower-defense.ts';
import type { ChargeOrder } from './cavalry.ts';
import type { CombatBoard, RecruitEntry, Soldier, Target } from './model.ts';
import { distance2, enemyTier, generalTarget, inArena, matchesPriority, nearbyOpponent, reach, soldierTarget } from './targeting.ts';

export type AttackOrder = { unit: Soldier; target: Target };
const limit = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

function occupy(unit: Soldier, arena: typeof ARENA) {
  unit.x = limit(unit.x, arena.left, arena.right);
  unit.y = limit(unit.y, arena.top, arena.bottom);
}

function enterField(unit: Soldier, entry: RecruitEntry, time: number) {
  if (entry.airdrop) {
    const drop = entry.airdrop;
    const progress = limit((time - drop.startedAt) / drop.duration, 0, 1);
    // Ease at both ends, with a small continuous sideways drift that vanishes on landing.
    const eased = progress * progress * (3 - 2 * progress);
    unit.x = drop.startX + (entry.destination.x - drop.startX) * eased + Math.sin(progress * Math.PI * 2) * drop.sway * Math.sin(progress * Math.PI);
    unit.y = entry.startY + (entry.destination.y - entry.startY) * eased;
    unit.aimX = 0; unit.aimY = 1;
    if (time + 1e-8 >= drop.startedAt + drop.duration) {
      unit.x = entry.destination.x; unit.y = entry.destination.y;
      unit.entry = undefined; unit.enteredAt = time; unit.airdropLandedAt = time; unit.mode = 'idle';
    }
    return;
  }
  const goal = entry.merged ? entry.destination : { x: unit.x, y: entry.mergeY };
  const dx = goal.x - unit.x, dy = goal.y - unit.y;
  const length = Math.hypot(dx, dy);
  const step = unit.stats.moveSpeed * COMBAT_STEP;
  if (length > 0) { unit.aimX = dx / length; unit.aimY = dy / length; }
  const distance = Math.min(length, step);
  unit.x += unit.aimX * distance;
  unit.y += unit.aimY * distance;
  unit.walkDistance = (unit.walkDistance ?? 0) + distance;
  if (length <= step) {
    if (!entry.merged) entry.merged = true;
    else {
      unit.entry = undefined;
      unit.enteredAt = time;
      unit.mode = 'idle';
    }
  }
}

function meleeFront(units: readonly Soldier[], team: Team): number | undefined {
  let front: number | undefined;
  for (const unit of units) {
    if (!unit.hp || unit.entry || unit.raidLane !== undefined || unit.stats.weapon.kind !== 'melee') continue;
    if (front === undefined || (team === 'ally' ? unit.y < front : unit.y > front)) front = unit.y;
  }
  return front;
}

/** Plans from pre-move positions, then commits movement before weapons resolve. */
export function moveSoldiers(roster: CombatBoard, time: number, arena = ARENA) {
  const attacks: AttackOrder[] = [];
  const charges: ChargeOrder[] = [];
  const arrivals: { unit: Soldier; entry: RecruitEntry }[] = [];
  const moves: { unit: Soldier; dx: number; dy: number; forced?: boolean }[] = [];
  const rush = (unit: Soldier, target: Soldier) => {
    const dx = target.x - unit.x, dy = target.y - unit.y;
    const length = Math.hypot(dx, dy);
    if (length > 0) { unit.aimX = dx / length; unit.aimY = dy / length; }
    // Move to the body edge, so a walking target cannot indefinitely evade contact by one step.
    const step = Math.min(CHARGE.speed * COMBAT_STEP, Math.max(0, length - unit.radius - target.radius));
    moves.push({ unit, dx: unit.aimX * step, dy: unit.aimY * step });
    charges.push({ unit, target });
    unit.mode = 'chasing';
  };
  const front = roster.commanders && { ally: meleeFront(roster.teams.ally, 'ally'), enemy: meleeFront(roster.teams.enemy, 'enemy') };
  const priorities = { ally: enemyTier(roster, 'ally'), enemy: enemyTier(roster, 'enemy') };
  const opposingAir = { ally: roster.teams.enemy.find(candidate => candidate.hp && candidate.airborne), enemy: roster.teams.ally.find(candidate => candidate.hp && candidate.airborne) };
  const grid = roster.soldiers.length >= 12 ? new SoldierGrid(roster.soldiers) : undefined;
  const threats = { ally: towerThreats(roster, 'ally', arena), enemy: towerThreats(roster, 'enemy', arena) };
  const squads = squadAssignments(roster, arena, { grid, threats, priorities });
  for (const unit of roster.soldiers) {
    if (!unit.hp || unit.heroUltimate?.cast || unit.scientistCast || unit.scientistCrush || unit.riftChanneling || unit.brawlerSlamming) continue;
    const air = opposingAir[unit.team];
    const priority = air && !canEngage(unit, air) ? enemyTier(roster, unit.team, unit) : priorities[unit.team];
    const unitThreats = threats[unit.team].filter(candidate => canEngage(unit, candidate));
    unit.lastMove = undefined;
    const forced = unit.anchored ? undefined : knockbackStep(unit, time);
    if (forced) { moves.push({ unit, ...forced, forced: true }); continue; }
    if (unit.entry) {
      if (unit.entry.airdrop) { arrivals.push({ unit, entry: unit.entry }); continue; }
      // Do not run through an enemy just to finish reaching the formation marker.
      if (!inArena(unit, arena) || !nearbyOpponent(roster, unit, Math.min(unit.stats.reach, 42), priority, grid)) {
        arrivals.push({ unit, entry: unit.entry });
        continue;
      }
      unit.entry = undefined;
      unit.enteredAt = time;
    }
    if (unit.charge) {
      const target = roster.entities.get(unit.charge.targetId);
      if (target?.kind === 'soldier' && target.hp && canEngage(unit, target) && (matchesPriority(target, priority) || unitThreats.includes(target)) && time <= unit.charge.until + 1e-8) {
        rush(unit, target);
        continue;
      }
      unit.charge = undefined;
    }
    let target = unit.targetId ? roster.entities.get(unit.targetId) : undefined;
    if (target && !canEngage(unit, target)) { target = undefined; unit.targetId = undefined; unit.swingAt = undefined; }
    if (squads.has(unit)) {
      const assigned = squads.get(unit);
      if (!assigned) {
        unit.targetId = undefined;
        unit.swingAt = undefined;
        const staging = squadStagingPoint(unit, unitThreats.length ? unitThreats : roster.teams[unit.team === 'ally' ? 'enemy' : 'ally'].filter(candidate => canEngage(unit, candidate)));
        if (staging) {
          const dx = limit(staging.x, arena.left, arena.right) - unit.x;
          const dy = limit(staging.y, arena.top, arena.bottom) - unit.y;
          const length = Math.hypot(dx, dy);
          if (length > 8) {
            const step = Math.min(length - 8, unit.stats.moveSpeed * COMBAT_STEP);
            unit.aimX = dx / length; unit.aimY = dy / length;
            moves.push({ unit, dx: unit.aimX * step, dy: unit.aimY * step });
            unit.mode = 'chasing';
          } else unit.mode = 'idle';
        } else unit.mode = 'idle';
        continue;
      }
      if (assigned !== target) unit.swingAt = undefined;
      target = assigned;
      unit.targetId = assigned.id;
    }
    if (unit.hero) {
      // Story boss punches the nearest opponent, regardless of troop/hero priority.
      const brawlerBoss = unit.hero === 'hero-brawler' && !!unit.storyBossForm;
      const held = brawlerBoss && unit.swingAt !== undefined && target?.kind === 'soldier' && target.hp && canEngage(unit, target) ? target : undefined;
      const nearest = brawlerBoss ? roster.teams.ally.filter(candidate => candidate.hp > 0 && inArena(candidate, arena) && canEngage(unit, candidate))
        .reduce<Soldier | undefined>((best, candidate) => !best || distance2(unit, candidate) < distance2(unit, best) ? candidate : best, undefined) : undefined;
      const next = brawlerBoss ? held ?? nearest : generalTarget(roster, unit, arena, priority);
      if (next !== target && !(unit.hero === 'hero-diao-chan' && next)) unit.swingAt = undefined;
      target = next;
      unit.targetId = next?.id;
    } else {
      const close = nearbyOpponent(roster, unit, unit.stats.reach, priority, grid);
      const urgent = unitThreats[0];
      const blockers = !urgent && !squads.has(unit) ? towerFrontlineBlockers(roster, unit, arena) : undefined;
      const blocker = blockers?.reduce<Soldier | undefined>((best, enemy) =>
        !best || distance2(unit, enemy) < distance2(unit, best) ? enemy : best, undefined);
      const currentDuel = target?.kind === 'soldier' && target.hp > 0 &&
        (unit.swingAt !== undefined || distance2(unit, target) <= (reach(unit, target) + .01) ** 2);
      const local = !urgent && !squads.has(unit) && !currentDuel
        ? nearbyOpponent(roster, unit, Math.min(unit.stats.reach, 42), undefined, grid) : undefined;
      const intercept = blocker ?? (local?.hero ? local : undefined);
      const breach = blockers && !intercept ? towerBreachTarget(roster, unit, arena) : undefined;
      if (!squads.has(unit) && (unit.swingAt === undefined || !target?.hp) && (urgent || intercept || breach)) {
        const next = urgent ?? intercept ?? breach;
        if (next !== target) unit.swingAt = undefined;
        target = next;
        unit.targetId = target?.id;
      }
      const dueling = target?.kind === 'soldier' && target.hp > 0 &&
        (unit.swingAt !== undefined || distance2(unit, target) <= (reach(unit, target) + .01) ** 2);
      const marching = target?.kind === 'cart' && unit.recruitedAt !== undefined && unit.raidLane === undefined && distance2(unit, target) > reach(unit, target) ** 2;
      const resumeRaid = target?.kind === 'soldier' && unit.raidLane !== undefined && !dueling;
      if (!squads.has(unit) && !urgent && !intercept && !breach && ((close && !dueling) || !target?.hp || !matchesPriority(target, priority) || marching || resumeRaid)) {
        const next = close ?? soldierTarget(roster, unit, priority);
        if (next !== target || !target?.hp) unit.swingAt = undefined;
        target = next;
        unit.targetId = target?.id;
      }
      if (!unit.anchored && unit.troop === 'cavalry' && !unit.elite && !breach && !close && unit.swingAt === undefined &&
          time >= unit.readyAt && time + 1e-8 >= (unit.chargeReadyAt ?? 0)) {
        const candidate = squads.has(unit) ? (target?.kind === 'soldier' &&
          distance2(unit, target) <= (unit.radius + target.radius + unit.stats.reach + CHARGE.extraReach + .01) ** 2 ? target : undefined)
          : nearbyOpponent(roster, unit, unit.stats.reach + CHARGE.extraReach, priority, grid);
        if (candidate) {
          unit.targetId = candidate.id;
          unit.charge = { targetId: candidate.id, until: time + CHARGE.maxTime };
          unit.chargeReadyAt = time + CHARGE.cooldown;
          rush(unit, candidate);
          continue;
        }
      }
    }
    if (!target) { unit.mode = 'idle'; continue; }
    attacks.push({ unit, target });
    // Raiding cavalry ride around the melee before turning in to strike the cart.
    const raid = target.kind === 'cart' && unit.raidLane !== undefined && Math.abs(target.y - unit.y) > 176;
    const goalX = raid ? unit.raidLane! : target.x;
    const goalY = raid ? target.y + (unit.team === 'ally' ? 170 : -170) : target.y;
    const dx = goalX - unit.x, dy = goalY - unit.y;
    const length = Math.hypot(dx, dy);
    if (length > 0) { unit.aimX = dx / length; unit.aimY = dy / length; }
    if (unit.swingAt !== undefined) continue;
    if (unit.hero || unit.anchored) { unit.mode = 'idle'; continue; }
    const excess = length - (raid ? 0 : reach(unit, target));
    if (excess > .001) {
      const step = Math.min(excess + .001, unit.stats.moveSpeed * COMBAT_STEP);
      const flank = squads.has(unit) && target.kind === 'soldier'
        ? squadFlankDirection(unit, target, roster.teams[unit.team]) : undefined;
      if (flank) { unit.aimX = flank.x; unit.aimY = flank.y; }
      let dy = unit.aimY * step;
      const rank = front?.[unit.team];
      if (unit.recruitedAt !== undefined && unit.stats.weapon.kind === 'arrow' && rank !== undefined) {
        const gap = RECRUIT_ENTRY.rearGap;
        // Stay behind the moving front; loss of a melee unit does not teleport the back line.
        if (unit.team === 'ally' && dy < 0) dy = Math.max(dy, Math.min(0, rank + gap - unit.y));
        if (unit.team === 'enemy' && dy > 0) dy = Math.min(dy, Math.max(0, rank - gap - unit.y));
      }
      moves.push({ unit, dx: unit.aimX * step, dy });
      unit.mode = 'chasing';
    } else unit.mode = 'idle';
  }
  // Measure both teams' movement against the same pre-move positions.
  for (const { unit, entry } of arrivals) enterField(unit, entry, time);
  for (const { unit, dx, dy, forced } of moves) {
    const { x, y } = unit;
    unit.x += dx; unit.y += dy;
    occupy(unit, arena);
    if (forced) continue;
    unit.lastMove = { x: unit.x - x, y: unit.y - y };
    unit.walkDistance = (unit.walkDistance ?? 0) + Math.hypot(unit.lastMove.x, unit.lastMove.y);
  }
  separateSoldiers(roster.soldiers, arena);

  return { attacks, charges };
}
