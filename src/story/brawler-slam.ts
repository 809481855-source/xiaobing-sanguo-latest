import type { CombatBoard, Damage, Pos, Soldier } from '../battle/combat/model.ts';
import { ARENA } from '../battle/combat/config.ts';
import { inArena } from '../battle/combat/targeting.ts';
import { BRAWLER_BOSS_TROOP_DAMAGE, BRAWLER_PUNCH } from '../battle/combat/brawler-punch.ts';
import type { BrawlerLanding } from './brawler-entrance.ts';

export const BRAWLER_SLAM = { first: 1.0, charge: .20, flight: .56, recover: .08, cooldown: 5,
  reach: 460, frontGap: 70, radius: 280, aspectY: .52, apex: 132, damage: 160 } as const;
export type BrawlerSlamCast = Pos & { from: Pos; at: number; launchAt: number; hitsAt: number; landedAt?: number; returning?: boolean };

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

const canSlamTarget = (unit: Soldier) => unit.hp > 0 && !unit.airborne && inArena(unit, ARENA);

export class BrawlerSlam {
  cast?: BrawlerSlamCast;
  landing?: BrawlerLanding;
  readonly effects: BrawlerLanding[] = [];
  private nextAt = Infinity;
  private phase: 'waiting' | 'slam' | 'punch' | 'return' = 'waiting';
  private punches = 0;
  private lastPunch?: number;
  private punchDeadline = Infinity;
  private center: Pos = { x: 360, y: 800 };

  begin(time: number, center: Pos = { x: 360, y: 800 }) {
    this.center = { ...center }; this.phase = 'waiting'; this.nextAt = time + BRAWLER_SLAM.first;
  }

  clear(boss?: Soldier) {
    this.cast = undefined;
    this.landing = undefined;
    this.effects.length = 0;
    this.phase = 'waiting';
    if (boss) { boss.brawlerSlamming = undefined; boss.brawlerJumpLift = undefined; }
  }

  prepare(boss: Soldier, time: number, board: CombatBoard, random: () => number = Math.random) {
    const rule = BRAWLER_SLAM;
    while (this.effects.length && time - this.effects[0].at >= 1) this.effects.shift();
    if (!boss.hp) { this.clear(boss); return; }
    if (this.phase === 'slam' || this.phase === 'return') {
      const cast = this.cast!;
      if (this.phase === 'return' && time + 1e-8 >= cast.hitsAt) {
        boss.x = cast.x; boss.y = cast.y; boss.brawlerJumpLift = undefined;
        this.cast = undefined; this.phase = 'waiting';
        this.landing = { x: boss.x, y: boss.y, at: time }; this.effects.push(this.landing);
        boss.brawlerSlamming = undefined;
      } else if (this.phase === 'slam' && cast.landedAt !== undefined && time + 1e-8 >= cast.hitsAt + rule.recover) {
        this.cast = undefined; this.phase = 'punch'; this.punches = 0;
        this.lastPunch = boss.brawlerPunchAt; this.punchDeadline = time + 4;
        boss.brawlerSlamming = undefined; boss.readyAt = time;
      } else {
        const pose = brawlerSlamPose(cast, time);
        if (pose) { boss.x = pose.x; boss.y = pose.y; }
        boss.brawlerJumpLift = pose?.lift || undefined;
        return;
      }
    }
    if (this.phase === 'punch') {
      if (boss.brawlerPunchAt !== undefined && boss.brawlerPunchAt !== this.lastPunch) {
        this.lastPunch = boss.brawlerPunchAt; this.punches++; this.punchDeadline = time + 4;
      }
      if ((this.punches >= 3 && time + 1e-8 >= boss.strikeUntil) || time >= this.punchDeadline ||
          !board.teams.ally.some(unit => canSlamTarget(unit) && Math.hypot(unit.x - boss.x, unit.y - boss.y) <= BRAWLER_PUNCH.bossReach)) {
        boss.swingAt = undefined; boss.brawlerSlamming = true;
        const launchAt = time, hitsAt = time + rule.flight;
        this.cast = { ...this.center, from: { x: boss.x, y: boss.y }, at: time, launchAt, hitsAt, returning: true };
        this.effects.push({ x: boss.x, y: boss.y, at: time });
        this.phase = 'return';
      }
      return;
    }
    // The boss can punch nearby enemies while the leap is cooling down.
    boss.brawlerSlamming = undefined;
    if (time + 1e-8 < this.nextAt) return;
    const candidates = board.teams.ally.filter(canSlamTarget);
    if (!candidates.length) return;
    const target = candidates[Math.min(candidates.length - 1, Math.floor(random() * candidates.length))];
    const length = Math.hypot(target.x - boss.x, target.y - boss.y);
    const dirX = length > 1e-6 ? (target.x - boss.x) / length : 0;
    const dirY = length > 1e-6 ? (target.y - boss.y) / length : 1;
    const x = Math.max(ARENA.left + boss.radius, Math.min(ARENA.right - boss.radius, target.x - dirX * rule.frontGap));
    const y = Math.max(ARENA.top + boss.radius, Math.min(ARENA.bottom - boss.radius, target.y - dirY * rule.frontGap));
    boss.aimX = dirX; boss.aimY = dirY;
    boss.brawlerSlamming = true; boss.swingAt = undefined;
    const launchAt = time + rule.charge, hitsAt = launchAt + rule.flight;
    this.nextAt = launchAt + rule.cooldown - rule.charge;
    this.effects.push({ x: boss.x, y: boss.y, at: launchAt });
    this.cast = { x, y, from: { x: boss.x, y: boss.y }, at: time, launchAt, hitsAt };
    this.phase = 'slam';
  }

  resolve(boss: Soldier, time: number, board: CombatBoard, hits: Damage[]) {
    const cast = this.cast;
    if (!boss.hp || !cast || cast.returning || cast.landedAt !== undefined || time + 1e-8 < cast.hitsAt) return;
    cast.landedAt = time;
    boss.x = cast.x; boss.y = cast.y;
    boss.brawlerJumpLift = undefined;
    this.landing = { x: cast.x, y: cast.y, at: time }; this.effects.push(this.landing);
    for (const target of board.teams.ally) if (canSlamTarget(target) && insideBrawlerSlam(cast, target)) {
      hits.push({ target, amount: target.hero ? BRAWLER_SLAM.damage : BRAWLER_BOSS_TROOP_DAMAGE, team: 'enemy', kind: 'melee', groundShatter: true });
    }
  }
}
