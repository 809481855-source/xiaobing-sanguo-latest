import { DESIGN } from '../catalog.ts';
import { scientistOrbAt } from '../scientist-anatomy.ts';
import type { Team } from '../catalog.ts';
import { airborneLift } from './airborne.ts';
import { hitY } from './damage.ts';
import type { Damage, Pos, Projectile, Soldier } from './model.ts';
import type { BattleRoster } from './roster.ts';

/** Second-form-only tuning; durations are battle seconds and damage is direct HP. */
export const SCIENTIST_RIFT = {
  first: 5.8, windup: 35 / 60, duration: 10, close: .54, cooldown: 22, burstTime: 1.13,
  forward: 55, width: 492, height: 246, blastWidth: 535, damage: 60, edgeInset: 32,
} as const;
const R = SCIENTIST_RIFT, EPS = 1e-8;
export type ScientistRiftCast = { at: number; orb: Pos; center: Pos };
export type ScientistRiftWindow = ScientistRiftCast & { openAt: number; endAt: number };
export type RiftIntake = Readonly<{ from: Pos; to: Pos; at: number; endAt: number; unit?: Soldier; lift?: number; shot?: Projectile }>;
export type ScientistRiftVisual = { readonly cast?: ScientistRiftCast; readonly active?: ScientistRiftWindow;
  readonly burst?: { center: Pos; at: number }; readonly intakes: readonly RiftIntake[] };

export function riftWidthFit(x: number) {
  return Math.max(.18, Math.min(1, (Math.min(x, DESIGN.width - x) - R.edgeInset) / (R.blastWidth * .5)));
}

export class ScientistRift implements ScientistRiftVisual {
  private readyAt = Infinity;
  cast?: ScientistRiftCast;
  active?: ScientistRiftWindow;
  burst?: { center: Pos; at: number };
  readonly intakes: RiftIntake[] = [];

  get busy() { return !!(this.cast || this.active); }
  beginForm(time: number) { this.clear(); this.readyAt = time + R.first; }
  clear() { this.cast = this.active = this.burst = undefined; this.intakes.length = 0; }

  prepare(boss: Soldier, time: number, roster: BattleRoster, anotherCastOwnsBoss: boolean) {
    if (!boss.hp || boss.storyBossForm !== 2) { boss.riftChanneling = undefined; this.clear(); return; }
    if (this.burst && time - this.burst.at + EPS >= R.burstTime) this.burst = undefined;
    if (this.active) return;
    if (!this.cast) {
      if (anotherCastOwnsBoss || time + EPS < this.readyAt || !roster.teams.ally.some(u => u.hero && u.hp)) return;
      // Keep the confirmed south-facing hand and horizontal seam, independent of targeting.
      boss.aimX = 0; boss.aimY = 1; boss.targetId = undefined; boss.strikeDirection = undefined;
      boss.swingAt = undefined; boss.charge = undefined; boss.mode = 'idle'; boss.strikeUntil = time;
      boss.riftChanneling = true;
      this.cast = { at: time, orb: scientistOrbAt(2, 0, boss), center: { x: boss.x, y: boss.y + R.forward } };
    }
    if (time + EPS >= this.cast.at + R.windup) {
      this.active = { ...this.cast, openAt: time, endAt: time + R.duration };
      this.cast = undefined;
    }
  }

  intercepting(time: number) { return !!this.active && time + EPS < this.active.endAt; }

  private intake(from: Pos, time: number, extra: Pick<RiftIntake, 'unit' | 'lift' | 'shot'> = {}) {
    const window = this.active;
    if (!window || !this.intercepting(time)) return;
    const { x, y } = window.center;
    const extent = R.width * riftWidthFit(x) * .34;
    const to = { x: x + Math.max(-extent, Math.min(extent, (from.x - x) * .67)), y };
    const distance = Math.hypot(from.x - to.x, from.y - to.y);
    const travel = Math.min(1.23, Math.max(.31, distance / (extra.unit ? 390 : 670)));
    this.intakes.push({ from, to, at: time, endAt: Math.min(time + travel, window.endAt), ...extra });
  }

  swallowSkill(team: Team, from: Pos, time: number, shot?: Projectile) {
    if (team !== 'ally' || !this.intercepting(time)) return false;
    this.intake({ x: from.x, y: from.y }, time, { shot });
    return true;
  }

  absorbTroops(roster: BattleRoster, time: number) {
    for (let i = this.intakes.length - 1; i >= 0; i--) if (time + EPS >= this.intakes[i].endAt) this.intakes.splice(i, 1);
    if (!this.intercepting(time)) return;
    roster.consumeTroops(unit => this.intake({ x: unit.x, y: hitY(unit) - airborneLift(unit, time) }, time,
      { unit, lift: airborneLift(unit, time) }));
  }

  explode(boss: Soldier, roster: BattleRoster, damage: Damage[], time: number) {
    const window = this.active;
    if (!window || time + EPS < window.endAt) return;
    this.active = undefined;
    this.intakes.length = 0;
    boss.riftChanneling = undefined;
    this.readyAt = time + R.cooldown;
    if (!boss.hp) return;
    this.burst = { center: window.center, at: window.endAt };
    // The burst targets every living allied hero, not a spatial damage zone. The renderer
    // consumes each real hit to show the distant arrival spark; carts and troops are excluded.
    for (const unit of roster.teams.ally) if (unit.hero && unit.hp) damage.push({ target: unit,
      kind: 'scientist-rift', amount: R.damage, team: 'enemy' });
  }
}

