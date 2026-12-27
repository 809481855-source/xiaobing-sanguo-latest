import { ARENA } from '../battle/combat/config.ts';
import type { CombatBoard, Damage, Pos, Soldier, Target } from '../battle/combat/model.ts';
import { inArena } from '../battle/combat/targeting.ts';

/** Provisional story-only tuning, to be balanced after battle playtesting. */
export const DEMON_LUBU_SKILLS = {
  first: 1, interval: 4,
  retreatDamageFraction: .05, retreatHeroProximity: 100, retreatEffectTime: .36, retreatRecovery: .65,
  slam: { impactDelay: .9, duration: 1.4, vfxLead: .24, vfxAfter: .4, range: 250, maxLeap: 500, landingOffset: 80, halfAngle: Math.PI / 4, damage: 210 },
  roar: { impactDelay: .75, duration: 1.4, damage: 110 },
  horses: { releaseDelay: .7, duration: 2.4, speed: 530, travel: 1200, spacing: 54, radius: 28, damage: 85 },
} as const;
export type DemonSkillKind = 'slam' | 'roar' | 'horses';
export type DemonCast = { kind: DemonSkillKind; at: number; origin: Pos; dir: Pos; applied: boolean; landing?: Pos };
export type DemonHorse = { origin: Pos; dir: Pos; at: number; previous: number; hits: Set<string> };

const eligible = (unit: Target) => unit.team === 'ally' && unit.hp > 0 && (unit.kind === 'cart' || inArena(unit, ARENA));
const grounded = (unit: Target) => unit.kind === 'cart' || !unit.airborne;
const targets = (board: CombatBoard): Target[] => [...board.teams.ally, ...(board.carts.ally ? [board.carts.ally] : [])];
const EPS = 1e-8;
const length = (p: Pos) => Math.hypot(p.x, p.y);
const unitVector = (p: Pos): Pos => { const n = length(p); return n > EPS ? { x: p.x / n, y: p.y / n } : { x: 0, y: 1 }; };
const distanceToSegment = (p: Pos, a: Pos, b: Pos) => {
  const dx = b.x - a.x, dy = b.y - a.y, d = dx * dx + dy * dy;
  const t = d ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / d)) : 0;
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
};

/** Scenario-only cast state, driven entirely by the existing combat clock. */
export class DemonLubuSkills {
  cast?: DemonCast;
  readonly horses: DemonHorse[] = [];
  private nextAt = Infinity;
  private nextIndex = 0;
  private home?: Pos;
  private retreatHp?: number;
  private retreatDamage = 0;
  private retreatQueued = false;
  teleport?: { from: Pos; to: Pos; at: number };
  begin(time: number, home?: Pos) { this.clear(); this.home = home && { ...home }; this.nextAt = time + DEMON_LUBU_SKILLS.first; }
  clear() {
    this.cast = undefined; this.horses.length = 0; this.nextAt = Infinity; this.nextIndex = 0;
    this.home = undefined; this.retreatHp = undefined; this.retreatDamage = 0; this.retreatQueued = false; this.teleport = undefined;
  }

  /** Only count damage while the landed boss is close to a living allied hero. */
  afterDamage(boss: Soldier, board: CombatBoard, time: number) {
    if (!boss.hp || this.retreatHp === undefined || !this.home) return;
    if (!this.retreatQueued) {
      const nearHero = board.teams.ally.some(unit => unit.hero && unit.hp > 0 && !unit.entry &&
        Math.hypot(unit.x - boss.x, unit.y - boss.y) <=
          boss.radius + unit.radius + DEMON_LUBU_SKILLS.retreatHeroProximity);
      if (!nearHero) { this.retreatHp = boss.hp; this.retreatDamage = 0; return; }
      this.retreatDamage += Math.max(0, this.retreatHp - boss.hp);
      this.retreatHp = boss.hp;
      if (this.retreatDamage + EPS < boss.maxHp * DEMON_LUBU_SKILLS.retreatDamageFraction) return;
      this.retreatQueued = true;
    }
    // Finish the active cast first, so a leap lands and its hit/VFX cannot be erased.
    if (this.cast) return;
    const from = { x: boss.x, y: boss.y }, to = { ...this.home };
    boss.x = to.x; boss.y = to.y;
    this.retreatHp = undefined; this.retreatDamage = 0; this.retreatQueued = false;
    this.nextAt = time + DEMON_LUBU_SKILLS.retreatRecovery;
    this.teleport = { from, to, at: time };
  }

  advance(boss: Soldier, board: CombatBoard, time: number, damage: Damage[]) {
    if (!boss.hp) { this.clear(); return; }
    if (!this.home) this.home = { x: boss.x, y: boss.y };
    if (this.teleport && time - this.teleport.at >= DEMON_LUBU_SKILLS.retreatEffectTime) this.teleport = undefined;
    if (!this.cast && time + EPS >= this.nextAt) {
      const kind = (['slam', 'roar', 'horses'] as const)[this.nextIndex % 3];
      // Do not lock a ground-only leap onto an airborne unit.
      const target = targets(board).filter(u => eligible(u) && (kind !== 'slam' || grounded(u))).reduce<Target | undefined>((best, u) =>
        !best || Math.hypot(u.x - boss.x, u.y - boss.y) < Math.hypot(best.x - boss.x, best.y - boss.y) ? u : best, undefined);
      if (target) {
        this.nextIndex++;
        const dir = unitVector({ x: target.x - boss.x, y: target.y - boss.y });
        // Advance toward the locked target by at most one leap, never across the whole field.
        const leap = Math.min(DEMON_LUBU_SKILLS.slam.maxLeap,
          Math.max(0, length({ x: target.x - boss.x, y: target.y - boss.y }) - DEMON_LUBU_SKILLS.slam.landingOffset));
        const landing = kind === 'slam' ? {
          x: Math.max(ARENA.left, Math.min(ARENA.right, boss.x + dir.x * leap)),
          y: Math.max(ARENA.top, Math.min(ARENA.bottom, boss.y + dir.y * leap)),
        } : undefined;
        this.cast = { kind, at: time, origin: { x: boss.x, y: boss.y }, dir, applied: false, landing };
        this.nextAt = time + DEMON_LUBU_SKILLS.interval;
      }
    }
    const cast = this.cast;
    if (cast) {
      const rule = DEMON_LUBU_SKILLS[cast.kind], age = time - cast.at;
      if (cast.kind === 'slam' && cast.landing) {
        const p = Math.max(0, Math.min(1, age / DEMON_LUBU_SKILLS.slam.impactDelay));
        boss.x = cast.origin.x + (cast.landing.x - cast.origin.x) * p;
        boss.y = cast.origin.y + (cast.landing.y - cast.origin.y) * p;
      }
      const release = cast.kind === 'horses' ? DEMON_LUBU_SKILLS.horses.releaseDelay :
        cast.kind === 'roar' ? DEMON_LUBU_SKILLS.roar.impactDelay : DEMON_LUBU_SKILLS.slam.impactDelay;
      if (!cast.applied && age + EPS >= release) {
        cast.applied = true;
        if (cast.kind === 'slam' && this.retreatHp === undefined && this.home &&
          Math.hypot(boss.x - this.home.x, boss.y - this.home.y) > 32) {
          this.retreatHp = boss.hp; this.retreatDamage = 0;
        }
        if (cast.kind === 'horses') {
          for (const lane of [-1, 0, 1]) this.horses.push({ origin: {
            x: cast.origin.x - cast.dir.y * lane * DEMON_LUBU_SKILLS.horses.spacing,
            y: cast.origin.y + cast.dir.x * lane * DEMON_LUBU_SKILLS.horses.spacing,
          }, dir: cast.dir, at: cast.at + release, previous: 0, hits: new Set() });
        } else for (const target of targets(board)) {
          if (!eligible(target)) continue;
          if (cast.kind === 'slam') {
            if (!grounded(target)) continue;
            const center = cast.landing ?? cast.origin;
            const delta = { x: target.x - center.x, y: target.y - center.y }, dist = length(delta);
            if (dist > DEMON_LUBU_SKILLS.slam.range + target.radius ||
              (dist > EPS && (delta.x * cast.dir.x + delta.y * cast.dir.y) / dist < Math.cos(DEMON_LUBU_SKILLS.slam.halfAngle))) continue;
          }
          damage.push({ target, team: 'enemy', kind: 'melee', amount: rule.damage, canHitAir: cast.kind === 'roar', demonLubuImpact: true });
        }
      }
      if (age + EPS >= rule.duration) this.cast = undefined;
    }
    for (let i = this.horses.length - 1; i >= 0; i--) {
      const horse = this.horses[i], rule = DEMON_LUBU_SKILLS.horses;
      const distance = Math.min(rule.travel, Math.max(0, (time - horse.at) * rule.speed));
      const from = { x: horse.origin.x + horse.dir.x * horse.previous, y: horse.origin.y + horse.dir.y * horse.previous };
      const to = { x: horse.origin.x + horse.dir.x * distance, y: horse.origin.y + horse.dir.y * distance };
      for (const target of targets(board)) if (eligible(target) && grounded(target) && !horse.hits.has(target.id) &&
        distanceToSegment(target, from, to) <= rule.radius + target.radius) {
        horse.hits.add(target.id);
        damage.push({ target, team: 'enemy', kind: 'melee', amount: rule.damage, demonLubuImpact: true });
      }
      horse.previous = distance;
      if (distance + EPS >= rule.travel) this.horses.splice(i, 1);
    }
  }
}
