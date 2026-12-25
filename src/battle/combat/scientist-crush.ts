import { canAutoTarget } from './auto-target.ts';
import { DESIGN } from '../catalog.ts';
import type { Team } from '../catalog.ts';
import { SCIENTIST_WORLD_SCALE } from '../scientist-anatomy.ts';
import { scientistThrowHand, scientistThrowRow, scientistThrowWindup } from '../scientist-throw.ts';
import { airborneLift } from './airborne.ts';
import { damageAfterDefense, hitY } from './damage.ts';
import type { CombatBoard, Damage, Direction, HeroSkillInterceptor, Pos, Soldier, Target } from './model.ts';

/** All sizes are world pixels; the timing follows the approved V4 presentation. */
export const SCIENTIST_CRUSH = {
  first: 1.55, windup: .42, recovery: .13, cooldown: 7.6, seek: 435, shotRange: 485, speed: 505,
  headRadius: 19, radiusX: 127, radiusY: 83, edgeLightX: 228, edgeInset: 56, burstTime: .94, wakeLife: .45, muzzleTime: .12,
} as const;
const EPS = 1e-8;
const C = SCIENTIST_CRUSH;
type Board = Pick<CombatBoard, 'teams'> & { readonly entities: ReadonlyMap<string, Target> };

export type ScientistCrushCast = { at: number; targetId: string; anchor: Pos; aim: Direction; releasedAt?: number };
export type ScientistCrushFlight = Direction & { origin: Pos; at: number; distance: number; amount: number; range: number;
  fromThrow?: boolean;
  sourceTeam?: Team;
  end?: { at: number; contact: boolean } };
export type ScientistCrushBurst = Pos & { at: number };
export type ScientistCrushVisual = { readonly flight?: ScientistCrushFlight; readonly burst?: ScientistCrushBurst };

function aimFrom(from: Pos, to: Pos, fallback: Direction = { dirX: 0, dirY: 1 }): Direction {
  const x = to.x - from.x, y = to.y - from.y, d = Math.hypot(x, y);
  return d > EPS ? { dirX: x / d, dirY: y / d } : fallback;
}

const eligible = (target: Target | undefined, team: Team): target is Soldier => !!target?.hp && target.kind === 'soldier' && target.team === team && !target.entry?.airdrop;
const torso = (u: Soldier, time: number): Pos => ({ x: u.x, y: hitY(u) - airborneLift(u, time) });
const pointOn = (flight: ScientistCrushFlight, distance: number) => ({ x: flight.origin.x + flight.dirX * distance,
  y: flight.origin.y + flight.dirY * distance });

/** Check the complete path; the narrow leading orb, not its tail, triggers the burst. */
export function crushContact(from: Pos, direction: Direction, maxStep: number, target: Pos, radius: number): number {
  const x = target.x - from.x, y = target.y - from.y, r = radius + C.headRadius;
  const normal = x * direction.dirY - y * direction.dirX;
  if (Math.abs(normal) > r) return Infinity;
  const along = x * direction.dirX + y * direction.dirY;
  const chord = Math.sqrt(Math.max(0, r * r - normal * normal));
  return along + chord >= -EPS && along - chord <= maxStep + EPS ? Math.min(maxStep, Math.max(0, along - chord)) : Infinity;
}

/** Fit the entire authored halo into the portrait field without moving the impact point or cutting a side. */
export function scientistCrushWidthScale(center: Pos) {
  return Math.min(1, Math.max(.18, (Math.min(center.x, DESIGN.width - center.x) - 10) / C.edgeLightX));
}

export function scientistCrushArea(center: Pos, target: Pos) {
  return ((target.x - center.x) / (C.radiusX * scientistCrushWidthScale(center))) ** 2 +
    ((target.y - center.y) / C.radiusY) ** 2 <= 1 + EPS;
}

function travelLimit(origin: Pos, aim: Direction) {
  const axis = (n: number, d: number, low: number, high: number) => d < -EPS ? (low - n) / d : d > EPS ? (high - n) / d : Infinity;
  return Math.max(0, Math.min(C.shotRange, axis(origin.x, aim.dirX, C.edgeInset, DESIGN.width - C.edgeInset),
    axis(origin.y, aim.dirY, C.edgeInset, DESIGN.height - C.edgeInset)));
}

export class ScientistCrush implements ScientistCrushVisual {
  private readyAt = Infinity;
  flight?: ScientistCrushFlight;
  burst?: ScientistCrushBurst;

  clear() { this.flight = undefined; this.burst = undefined; }

  beginForm(time: number) { this.readyAt = time + C.first; }

  prepare(boss: Soldier, time: number, board: Board) {
    if (!boss.hp || (!boss.storyBossForm && boss.hero !== 'hero-scientist') || boss.scientistCast) { boss.scientistCrush = undefined; return; }
    const foe = boss.team === 'ally' ? 'enemy' : 'ally';
    const form = boss.storyBossForm ?? 1, scale = boss.storyBossForm ? SCIENTIST_WORLD_SCALE : SCIENTIST_WORLD_SCALE / 2;
    let cast = boss.scientistCrush;
    if (cast?.releasedAt !== undefined) {
      if (time - cast.releasedAt + EPS >= C.recovery) boss.scientistCrush = undefined;
      return;
    }
    if (!cast) {
      if (time + EPS < this.readyAt) return;
      let target: Soldier | undefined, d = Infinity;
      for (const u of board.teams[foe]) {
        if (!eligible(u, foe) || !canAutoTarget(u)) continue;
        const gap = Math.hypot(u.x - boss.x, u.y - boss.y);
        if (gap > C.seek) continue;
        if (!target || Number(!!u.hero) > Number(!!target.hero) || (!!u.hero === !!target.hero && gap < d)) {
          target = u; d = gap;
        }
      }
      if (!target) return;
      const aim = aimFrom(boss, target);
      cast = boss.scientistCrush = { at: time, targetId: target.id, anchor: scientistThrowHand(form, aim, boss, 0, scale), aim };
      boss.mode = 'idle'; boss.swingAt = undefined; boss.strikeUntil = time; boss.charge = undefined;
    }
    const target = board.entities.get(cast.targetId);
    if (!eligible(target, foe) || !canAutoTarget(target)) { boss.scientistCrush = undefined; this.readyAt = time + .60; return; }
    cast.aim = aimFrom(boss, target, cast.aim);
    boss.targetId = target.id; boss.aimX = cast.aim.dirX; boss.aimY = cast.aim.dirY;
    if (time - cast.at + EPS < C.windup) {
      cast.anchor = scientistThrowHand(form, cast.aim, boss, scientistThrowWindup(time - cast.at), scale);
      return;
    }
    cast.releasedAt = time;
    cast.anchor = scientistThrowHand(form, cast.aim, boss, 3, scale);
    this.readyAt = time + C.cooldown;
    const aim = aimFrom(cast.anchor, torso(target, time), cast.aim);
    this.flight = { ...aim, origin: { ...cast.anchor }, at: time, distance: 0, amount: boss.stats.damage, range: travelLimit(cast.anchor, aim),
      fromThrow: scientistThrowRow(cast.aim) >= 0, sourceTeam: boss.team };
  }

  advance(damage: Damage[], time: number, board: Board, intercept?: HeroSkillInterceptor) {
    if (this.burst && time - this.burst.at >= C.burstTime) this.burst = undefined;
    const shot = this.flight;
    if (!shot) return;
    if (shot.end) {
      if (time - shot.end.at >= C.wakeLife) this.flight = undefined;
      return;
    }
    const sourceTeam = shot.sourceTeam ?? 'enemy', foe = sourceTeam === 'ally' ? 'enemy' : 'ally';
    if (intercept?.(sourceTeam, pointOn(shot, shot.distance))) { this.flight = undefined; return; }
    // Shared fixed-step damage entries earlier in the tick can remove a target before this contact.
    const hp = new Map<Target, number>();
    for (const hit of damage) if (hit.target.team === foe && hit.target.kind === 'soldier') {
      hp.set(hit.target, (hp.get(hit.target) ?? hit.target.hp) - damageAfterDefense(hit, time));
    }
    const live = (s: Soldier) => eligible(s, foe) && (hp.get(s) ?? s.hp) > 0;
    const next = Math.min(shot.range, Math.max(shot.distance, (time - shot.at) * C.speed));
    const span = next - shot.distance, from = pointOn(shot, shot.distance);
    let contact = Infinity, primary: Soldier | undefined;
    for (const unit of board.teams[foe]) if (live(unit)) {
      const d = crushContact(from, shot, span, torso(unit, time), unit.radius);
      if (d < contact) { contact = d; primary = unit; }
    }
    if (contact !== Infinity) {
      shot.distance += contact;
      const p = pointOn(shot, shot.distance);
      shot.end = { at: time, contact: true };
      this.burst = { ...p, at: time };
      const direction = { dirX: shot.dirX, dirY: shot.dirY };
      for (const unit of board.teams[foe]) if (live(unit) && (unit === primary || scientistCrushArea(p, torso(unit, time)))) {
        damage.push({ target: unit, kind: 'scientist-crush', team: sourceTeam, amount: shot.amount, direction });
      }
    } else {
      shot.distance = next;
      if (next >= shot.range - EPS) shot.end = { at: time, contact: false };
    }
  }
}
