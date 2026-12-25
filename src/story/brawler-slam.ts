import type { CombatBoard, Damage, Pos, Soldier } from '../battle/combat/model.ts';
import { ARENA } from '../battle/combat/config.ts';
import { distance2, inArena } from '../battle/combat/targeting.ts';
import type { BrawlerLanding } from './brawler-entrance.ts';

export const BRAWLER_SLAM = { first: 2.8, charge: .32, flight: .56, recover: .67, cooldown: 7.4,
  reach: 460, frontGap: 70, radius: 155, aspectY: .52, apex: 132, damage: 64 } as const;
export type BrawlerSlamCast = Pos & { from: Pos; at: number; launchAt: number; hitsAt: number; landedAt?: number };

export function insideBrawlerSlam(land: Pos, point: Pos) {
  return Math.hypot(point.x - land.x, (point.y - land.y) / BRAWLER_SLAM.aspectY) <= BRAWLER_SLAM.radius + 1e-8;
}

/** Same planted body frames as the entrance; only the ground path and height differ. */
export function brawlerSlamPose(cast: BrawlerSlamCast, time: number) {
  if (time + 1e-8 < cast.launchAt) return undefined;
  if (cast.landedAt !== undefined) {
    const age = time - cast.landedAt;
    if (age >= .51) return undefined;
    return { x: cast.x, y: cast.y, lift: 0, cel: age < .087 ? 4 : age < .215 ? 5 : age < .37 ? 6 : 7 };
  }
  const p = Math.max(0, Math.min(1, (time - cast.launchAt) / BRAWLER_SLAM.flight));
  const travel = p * (1.43 - .43 * p);
  return { x: cast.from.x + (cast.x - cast.from.x) * travel, y: cast.from.y + (cast.y - cast.from.y) * travel,
    lift: 4 * BRAWLER_SLAM.apex * p * (1 - p), cel: p < .32 ? 0 : p < .60 ? 1 : p < .83 ? 2 : 3 };
}

const canSlamHero = (unit: Soldier) => unit.hp > 0 && !!unit.hero && !unit.airborne && inArena(unit, ARENA);

export class BrawlerSlam {
  cast?: BrawlerSlamCast;
  landing?: BrawlerLanding;
  private nextAt = Infinity;

  begin(time: number) { this.nextAt = time + BRAWLER_SLAM.first; }

  clear(boss?: Soldier) {
    this.cast = undefined;
    this.landing = undefined;
    if (boss) { boss.brawlerSlamming = undefined; boss.brawlerJumpLift = undefined; }
  }

  prepare(boss: Soldier, time: number, board: CombatBoard) {
    const rule = BRAWLER_SLAM;
    if (!boss.hp) { this.clear(boss); return; }
    if (this.cast) {
      if (time + 1e-8 < this.cast.hitsAt + rule.recover) {
        const pose = brawlerSlamPose(this.cast, time);
        if (pose) { boss.x = pose.x; boss.y = pose.y; }
        boss.brawlerJumpLift = pose?.lift || undefined;
        return;
      }
      this.cast = undefined;
      boss.brawlerSlamming = undefined; // Let the old ground glow finish on its own clock.
    }
    if (time + 1e-8 < this.nextAt || boss.swingAt !== undefined || boss.strikeUntil + .18 > time) return;
    let target: Soldier | undefined;
    let best = rule.reach ** 2;
    for (const unit of board.teams.ally) {
      if (!canSlamHero(unit)) continue;
      const d = distance2(boss, unit);
      if (d < best || (d === best && (!target || unit.id < target.id))) { target = unit; best = d; }
    }
    if (!target) return;
    const length = Math.sqrt(best);
    const dirX = length > 1e-6 ? (target.x - boss.x) / length : 0;
    const dirY = length > 1e-6 ? (target.y - boss.y) / length : 1;
    const x = Math.max(ARENA.left + boss.radius, Math.min(ARENA.right - boss.radius, target.x - dirX * rule.frontGap));
    const y = Math.max(ARENA.top + boss.radius, Math.min(ARENA.bottom - boss.radius, target.y - dirY * rule.frontGap));
    boss.aimX = dirX; boss.aimY = dirY;
    boss.brawlerSlamming = true;
    const launchAt = time + rule.charge, hitsAt = launchAt + rule.flight;
    this.cast = { x, y, from: { x: boss.x, y: boss.y }, at: time, launchAt, hitsAt };
    this.nextAt = hitsAt + rule.cooldown;
  }

  resolve(boss: Soldier, time: number, board: CombatBoard, hits: Damage[]) {
    const cast = this.cast;
    if (!boss.hp || !cast || cast.landedAt !== undefined || time + 1e-8 < cast.hitsAt) return;
    cast.landedAt = time;
    boss.x = cast.x; boss.y = cast.y;
    boss.brawlerJumpLift = undefined;
    this.landing = { x: cast.x, y: cast.y, at: time };
    for (const target of board.teams.ally) if (canSlamHero(target) && insideBrawlerSlam(cast, target)) {
      hits.push({ target, amount: BRAWLER_SLAM.damage, team: 'enemy', kind: 'melee', groundShatter: true });
    }
  }
}
