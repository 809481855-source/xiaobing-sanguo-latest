import type { Team } from '../catalog.ts';
import { CombatCore } from './core.ts';
import { TROOP_HP_MULTIPLIER } from './config.ts';
import type { Cart, Commander, Damage, Formation, Pos } from './model.ts';
import { distance2, inCannonRange } from './targeting.ts';
import { fireSiegeShot } from './weapons.ts';
import { ORDER_SHIELD, ORDER_VOLLEY, SIEGE_WINDOW } from './level.ts';
import type { FieldOrder } from './level.ts';

// Preserve the simulation entry point for existing consumers of battle snapshots.
export type { BattleResult, Cannon, Cart, CartDebris, Commander, Formation, Impact, Projectile, ProjectileKind, Soldier, SoldierDeath, SoldierSpawn, Swing } from './model.ts';

/** Two-sided versus rules over the shared combat loop. */
export class CombatSimulation extends CombatCore {
  declare readonly carts: Readonly<Record<Team, Cart>>;
  declare readonly commanders?: Readonly<Record<Team, Commander>>;
  lastSiege?: { team: Team; at: number };
  merit = 0;
  fieldOrder?: { id: FieldOrder; at: number };
  orderVolley?: Pos & { at: number; fireAt: number; resolved: boolean };
  private siegeWave = 0;
  private siegeCount = 0;
  constructor(formation: Formation, random = Math.random) { super(formation, random); }

  get level() { return this.roster.level; }
  get waveNumber() { return this.roster.waveNumber; }
  get upcomingWave() { return this.level?.waves[this.waveNumber]; }

  get orderReady() {
    const level = this.level;
    return !!level && !this.result && !this.fieldOrder && this.elapsed >= level.orderFrom &&
      (this.merit >= level.meritNeeded || this.elapsed >= level.orderBy);
  }

  chooseOrder(order: FieldOrder) {
    if (!this.orderReady || !this.carts.ally.hp || !this.carts.enemy.hp) return false;
    const time = this.elapsed;
    const enemies = this.roster.teams.enemy.filter(unit => unit.hp > 0 && !unit.entry);
    const allies = this.roster.teams.ally.filter(unit => unit.hp > 0 && !unit.entry);
    this.fieldOrder = { id: order, at: time };
    switch (order) {
      case 'flank': {
        const left = enemies.filter(unit => unit.x < 360).length <= enemies.length / 2;
        const lanes = left ? [108, 151, 195] : [612, 569, 525];
        this.roster.summon('ally', lanes.map((x, i) => ({ x, y: 975 + i * 20, raidLane: x, troop: 'cavalry', maxHp: 53 * TROOP_HP_MULTIPLIER })),
          this.commanders?.ally.stats.maxAlive ?? 20, time);
        break;
      }
      case 'volley': {
        let center: Pos = { x: 360, y: 610 };
        let score = -1;
        // Target a real group; favor pushing troops over back-line generals on equal coverage.
        for (const candidate of enemies) {
          const nearby = enemies.reduce((n, unit) => n + (distance2(candidate, unit) <= ORDER_VOLLEY.radius ** 2 ? unit.hero ? 2 : 3 : 0), 0);
          if (nearby > score) { center = candidate; score = nearby; }
        }
        this.orderVolley = { x: center.x, y: center.y, at: time, fireAt: time + ORDER_VOLLEY.delay, resolved: false };
        break;
      }
      case 'shield': {
        const forward = allies.sort((a, b) => a.y - b.y || a.id.localeCompare(b.id));
        for (const unit of forward.slice(0, ORDER_SHIELD.targets)) unit.shieldUntil = time + ORDER_SHIELD.duration;
        break;
      }
    }
    return true;
  }

  protected appendModeDamage(damage: Damage[], time: number) {
    const order = this.orderVolley;
    if (!order || order.resolved || time + 1e-8 < order.fireAt) return;
    order.resolved = true;
    for (const target of this.roster.teams.enemy) {
      if (target.hp > 0 && !target.entry && distance2(order, target) <= ORDER_VOLLEY.radius ** 2)
        damage.push({ kind: 'wave', target, team: 'ally', amount: ORDER_VOLLEY.damage });
    }
  }

  protected beforeAttacks(time: number) {
    if (!this.level || !this.waveNumber) return;
    if (this.siegeWave !== this.waveNumber) { this.siegeWave = this.waveNumber; this.siegeCount = 0; }
    if (this.siegeCount >= SIEGE_WINDOW.shotsPerWave || time < (this.lastSiege?.at ?? -Infinity) + SIEGE_WINDOW.interval) return;
    const ally = this.livingRecruits('ally'), enemy = this.livingRecruits('enemy');
    const team = ally && !enemy ? 'ally' : enemy && !ally ? 'enemy' : undefined;
    if (!team) return;
    const advances = this.roster.teams[team].some(unit => unit.hp && unit.recruitedAt !== undefined && !unit.entry &&
      (team === 'ally' ? unit.y <= SIEGE_WINDOW.chargeFrom.ally : unit.y >= SIEGE_WINDOW.chargeFrom.enemy));
    const other = team === 'ally' ? 'enemy' : 'ally';
    if (advances && fireSiegeShot(this.carts[team], this.carts[other], this.projectiles, time, SIEGE_WINDOW.damage)) {
      this.siegeCount++;
      this.lastSiege = { team, at: time };
    }
  }

  livingRecruits(team: Team) { return this.roster.livingRecruits(team); }

  protected settleStep(_time: number, previousDeaths: number) {
    if (this.level) for (let i = previousDeaths; i < this.deaths.length; i++) {
      if (this.deaths[i].team === 'enemy') this.merit++;
    }

    const { ally, enemy } = this.carts;
    const noAttackers = !this.commanders && !this.projectiles.length && !this.soldiers.some(unit => unit.hp > 0) &&
      !inCannonRange(ally, enemy) && !inCannonRange(enemy, ally);
    if (!ally.hp || !enemy.hp || noAttackers || this.timeLimitReached) {
      this.result = ally.hp > enemy.hp ? 'won' : ally.hp < enemy.hp ? 'lost' : 'draw';
    }
  }
}
