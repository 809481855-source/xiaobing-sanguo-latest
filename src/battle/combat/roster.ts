import type { BrawlerFist } from './brawler-fist.ts';
import { BRAWLER_PUNCH } from './brawler-punch.ts';
import type { NewRecruitKind } from '../new-recruits.ts';
import { DESIGN, TEAMS } from '../catalog.ts';
import type { HeroSprite, Team, Troop } from '../catalog.ts';
import { COMBAT_STEP, ELITE_RECRUIT, HERO_STATS, RECRUIT_ENTRY, RECRUIT_STATS, TROOP_FALL_TIME, TROOP_STATS } from './config.ts';
import type { CommanderStats, RecruitPosition } from './config.ts';
import type { Cart, CombatSetup, Commander, RecruitEntry, Soldier, SoldierSpawn, Target } from './model.ts';
import type { LevelPlan } from './level.ts';
import type { HeroAttackLines } from './hero-attack-range.ts';
import { HERO_BASE_HP } from './heroes.ts';
import { MAX_HERO_LEVEL, usesProgression } from './player-progression.ts';

type RecruitTuning = Readonly<{
  maxHp?: number;
  radius?: number;
  damage?: number;
  moveSpeed?: number;
  elite?: boolean; // Explicit selection by a scenario wave, not a commander recruit.
}>;

/** Owns entity indexes, deployment schedules and commander orders. */
export class BattleRoster {
  heroLastReleaseAt?: number;
  readonly soldiers: Soldier[] = [];
  readonly scientistRecruits: Soldier[] = [];
  readonly brawlerFists: BrawlerFist[] = [];
  readonly carts: Readonly<{ ally: Cart; enemy?: Cart }>;
  readonly commanders?: Readonly<{ ally: Commander; enemy?: Commander }>;
  readonly timeLimit?: number;
  readonly deploymentTime: number;
  readonly level?: LevelPlan;
  readonly heroAttackLines?: HeroAttackLines;
  waveNumber = 0;
  readonly entities = new Map<string, Target>();
  readonly teams: Record<Team, Soldier[]> = { ally: [], enemy: [] };
  private recruitSerial = 0;
  private readonly allowEnemyEliteRecruits: boolean;
  private readonly recruitKinds: Record<Team, Record<Troop, number>> = {
    ally: { guard: 0, lancer: 0, archer: 0, cavalry: 0 },
    enemy: { guard: 0, lancer: 0, archer: 0, cavalry: 0 },
  };
  private readonly pendingGenerals: Record<Team, SoldierSpawn[]> = { ally: [], enemy: [] };
  private readonly generalInterval?: number;
  private nextGeneralAt = 0;
  private readonly random: () => number;

  constructor(formation: CombatSetup, random = Math.random) {
    this.random = random;
    this.allowEnemyEliteRecruits = formation.allowEnemyEliteRecruits === true;
    this.deploymentTime = formation.deploymentTime ?? 0;
    this.generalInterval = formation.generalInterval;
    this.nextGeneralAt = this.deploymentTime;
    this.timeLimit = formation.command?.timeLimit;
    this.level = formation.level;
    this.heroAttackLines = formation.heroAttackLines;
    if (formation.command) {
      const makeCommander = (stats: CommanderStats): Commander => ({
        stats, nextWaveAt: this.level?.waves[0]?.at ?? stats.firstWaveAt, nextSkillAt: stats.skill?.firstAt ?? Infinity,
        lord: this.level || stats.skill ? undefined : { nextHealAt: 0 },
      });
      const { ally, enemy } = formation.command.teams;
      this.commanders = enemy ? { ally: makeCommander(ally), enemy: makeCommander(enemy) } : { ally: makeCommander(ally) };
    }
    const cart = (team: Team, { cannon, ...body }: CombatSetup['carts']['ally']): Cart => {
      return {
        ...body, id: `cart-${team}`, team, kind: 'cart', hp: body.maxHp, debris: [],
        cannon: cannon ? { stats: cannon, readyAt: 0, muzzleIndex: 0 } : undefined,
      };
    };
    const ally = cart('ally', formation.carts.ally);
    const enemy = formation.carts.enemy && cart('enemy', formation.carts.enemy);
    this.carts = enemy ? { ally, enemy } : { ally };
    this.entities.set(ally.id, ally);
    if (enemy) this.entities.set(enemy.id, enemy);
    for (const spawn of formation.soldiers) {
      if (spawn.hero && usesProgression(formation, spawn.team)) continue; // This side recruits only by choosing cards.
      if (this.generalInterval !== undefined && spawn.hero) this.pendingGenerals[spawn.team].push(spawn);
      else this.addSoldier(spawn);
    }
  }

  private addSoldier(spawn: SoldierSpawn, recruitedAt?: number, entry?: RecruitEntry, tuning?: RecruitTuning) {
    if (this.entities.has(spawn.id)) throw new Error(`Duplicate combat entity: ${spawn.id}`);
    const punch = spawn.hero === 'hero-brawler' ? { damage: BRAWLER_PUNCH.damage, windup: BRAWLER_PUNCH.windup, cooldown: BRAWLER_PUNCH.cooldown } : {};
    const base = spawn.hero ? { ...HERO_STATS[spawn.troop], ...punch, maxHp: HERO_BASE_HP[spawn.hero] }
      : (recruitedAt === undefined ? TROOP_STATS : RECRUIT_STATS)[spawn.troop];
    const stats = tuning ? {
      ...base,
      maxHp: tuning.maxHp ?? base.maxHp,
      radius: tuning.radius ?? base.radius,
      damage: tuning.damage ?? base.damage,
      moveSpeed: tuning.moveSpeed ?? base.moveSpeed,
    } : base;
    const maxHp = Math.max(1, Math.round(spawn.maxHp ?? stats.maxHp));
    const soldier: Soldier = {
      ...spawn, kind: 'soldier', stats, radius: stats.radius, hp: maxHp, maxHp, recruitedAt, entry,
      mode: entry ? 'chasing' : 'idle', aimX: 0, aimY: spawn.team === 'ally' ? -1 : 1, readyAt: 0, strikeUntil: 0,
    };

    this.entities.set(soldier.id, soldier);
    this.teams[soldier.team].push(soldier);
    this.soldiers.push(soldier);
    if (soldier.hero === 'hero-scientist' && !soldier.storyBossForm) this.scientistRecruits.push(soldier);
    return soldier;
  }

  hasGeneral(team: Team, id: string) {
    return this.entities.has(id) || this.pendingGenerals[team].some(spawn => spawn.id === id);
  }

  private enterGeneral(spawn: SoldierSpawn, time: number) {
    const general = this.addSoldier(spawn);
    general.enteredAt = general.heroSummonedAt = time;
  }

  ownsHero(team: Team, hero: HeroSprite) {
    return this.teams[team].some(unit => unit.hero === hero) || this.pendingGenerals[team].some(spawn => spawn.hero === hero);
  }

  recruitGeneral(slot: Pick<SoldierSpawn, 'id' | 'x' | 'y' | 'team'>, hero: HeroSprite, troop: Troop, time: number) {
    const { id, x, y, team } = slot;
    if (!this.carts[team]?.hp || this.hasGeneral(team, id) || this.ownsHero(team, hero)) return false;
    this.enterGeneral({ id, x, y, team, hero, troop }, time);
    return true;
  }

  upgradeGeneral(team: Team, id: string, hero: HeroSprite, level: number, time: number) {
    const unit = this.entities.get(id);
    if (unit?.kind !== 'soldier' || unit.team !== team || unit.hero !== hero ||
        level !== (unit.heroLevel ?? 1) + 1 || level > MAX_HERO_LEVEL || !this.carts[team]?.hp) return false;
    const alive = unit.hp > 0;
    const oldMax = unit.maxHp;
    const baseMax = Math.round(oldMax / (1 + .18 * (level - 2)));
    unit.heroLevel = level;
    unit.heroUpgradedAt = time;
    unit.maxHp = Math.round(baseMax * (1 + .18 * (level - 1)));
    unit.stats = { ...unit.stats, damage: Math.round((hero === 'hero-brawler' ? BRAWLER_PUNCH.damage : HERO_STATS[unit.troop].damage) * (1 + .25 * (level - 1))) };
    if (alive) unit.hp += unit.maxHp - oldMax;
    else {
      // An upgrade can bring a fallen hero back without freeing or duplicating its slot.
      unit.hp = unit.maxHp;
      unit.fallAt = undefined;
      unit.mode = 'idle';
      unit.readyAt = time;
      unit.strikeUntil = time;
      unit.thunderRecoverUntil = undefined;
      unit.enteredAt = time;
    }
    return true;
  }

  spawnStoryBoss(spawn: Omit<SoldierSpawn, 'id' | 'team'> & { storyBossForm: 1 | 2 }, tuning: RecruitTuning) {
    return this.addSoldier({ ...spawn, team: 'enemy', id: `story-boss-${++this.recruitSerial}` }, undefined, undefined, tuning);
  }

  spawnRecruit(spawn: Omit<SoldierSpawn, 'id' | 'hero'>, time: number, entry?: RecruitEntry, tuning?: RecruitTuning, excludeLantern = false) {
    // Only a scenario's scheduled enemy can be an elite. Commander waves always use normal recruits.
    const elite = this.allowEnemyEliteRecruits && spawn.team === 'enemy' && tuning?.elite === true;
    const index = this.recruitKinds[spawn.team][spawn.troop]++;
    const kind: NewRecruitKind = elite ? (spawn.troop === 'lancer' || spawn.troop === 'cavalry' ? 'elite2' : 'elite1')
      : spawn.troop === 'cavalry' ? 'troop5' : spawn.troop === 'archer' ? (excludeLantern || index % 2 ? 'troop4' : 'troop2')
      : spawn.troop === 'lancer' ? 'troop1' : (index % 2 ? 'troop3' : 'troop1');
    const airborne = kind === 'troop2' ? true : spawn.airborne;
    const unit = this.addSoldier({ ...spawn, airborne, id: `recruit-${++this.recruitSerial}` }, time, entry, tuning);
    unit.recruitKind = kind;
    if (elite) {
      unit.elite = true;
      // Wave slot remains stable for scheduling; the independent elite uses its own melee weapon and reach.
      const role = RECRUIT_STATS[kind === 'elite1' ? 'guard' : 'lancer'];
      unit.stats = { ...unit.stats, weapon: role.weapon, reach: role.reach, windup: role.windup, cooldown: role.cooldown };
      unit.hp = unit.maxHp = Math.max(unit.maxHp, ELITE_RECRUIT.minHp);
      unit.stats = { ...unit.stats, maxHp: unit.maxHp };
    }
    if (!entry) unit.enteredAt = time;
    return unit;
  }

  livingRecruits(team: Team) {
    return this.teams[team].reduce((count, unit) => count + Number(unit.hp > 0 && unit.recruitedAt !== undefined), 0);
  }

  summon(team: Team, wave: readonly RecruitPosition[], cap: number, time: number) {
    const count = Math.max(0, Math.min(wave.length, cap - this.livingRecruits(team)));
    // Only player-lord reinforcement waves exclude lantern soldiers.
    const excludeLantern = team === 'ally';
    for (let index = 0; index < count; index++) {
      const point = wave[index];
      const body = { team, troop: point.troop, raidLane: point.raidLane, maxHp: point.maxHp,
        ...(point.airborne === undefined ? {} : { airborne: point.airborne }) };
      if (point.y !== undefined) {
        this.spawnRecruit({ ...body, x: point.x, y: point.y }, time, undefined, undefined, excludeLantern);
        continue;
      }
      const lane = point.x < DESIGN.width / 2 ? RECRUIT_ENTRY.left : RECRUIT_ENTRY.right;
      const { mergeY, frontY, rearY } = RECRUIT_ENTRY[team];
      const ranged = RECRUIT_STATS[point.troop].weapon.kind === 'arrow';
      const distance = RECRUIT_ENTRY.offscreen + this.random() * RECRUIT_ENTRY.spawnDepth + (ranged ? RECRUIT_ENTRY.rangedDelay : 0);
      const startY = team === 'ally' ? DESIGN.height + distance : -distance;
      const x = lane.x + this.random() * lane.width;
      const destination = { x: point.x + (this.random() - .5) * 32, y: ranged ? rearY : frontY };
      this.spawnRecruit({ ...body, x, y: startY },
        time, { startY, mergeY, destination, merged: false }, undefined, excludeLantern);
    }
    return count;
  }

  private issueOrders(team: Team, time: number) {
    const commander = this.commanders?.[team];
    if (!commander || !this.carts[team]?.hp) return;
    const { stats } = commander;
    const skill = stats.skill;
    if (skill && time + 1e-8 >= commander.nextSkillAt) {
      let count: number;
      if (skill.kind === 'reinforce') {
        count = this.summon(team, skill.wave, stats.maxAlive, time);
      } else {
        const wounded = this.teams[team].filter(unit => unit.hp > 0 && unit.hp < unit.maxHp);
        wounded.sort((a, b) => (b.maxHp - b.hp) - (a.maxHp - a.hp));
        const targets = wounded.slice(0, skill.targets);
        for (const unit of targets) {
          unit.hp = Math.min(unit.maxHp, unit.hp + skill.amount);
          unit.healedAt = time;
        }
        count = targets.length;
      }
      if (count) {
        commander.nextSkillAt = time + skill.cooldown;
        commander.skill = { at: time, count };
      }
    }
    if (!this.level && time + 1e-8 >= commander.nextWaveAt) {
      const reserve = skill?.kind === 'reinforce' ? skill.wave.length : 0;
      const count = this.summon(team, stats.wave, stats.maxAlive - reserve, time);
      commander.nextWaveAt += stats.waveInterval;
      if (count) commander.wave = { at: time, count };
    }
  }

  /** Detach absorbed troops without producing a kill, corpse, coins or ultimate charge. */
  consumeTroops(onConsume: (unit: Soldier) => void) {
    for (let i = this.soldiers.length - 1; i >= 0; i--) {
      const unit = this.soldiers[i];
      if (!unit.hp || unit.hero || unit.storyBossForm) continue;
      onConsume(unit);
      this.entities.delete(unit.id);
      const team = this.teams[unit.team];
      team.splice(team.indexOf(unit), 1);
      this.soldiers.splice(i, 1);
    }
  }

  private removeFallenRecruits(time: number) {
    // Keep the fade-out, then drop the unit from both collision and targeting indexes.
    for (let i = this.soldiers.length - 1; i >= 0; i--) {
      const unit = this.soldiers[i];
      if (unit.recruitedAt === undefined || unit.fallAt === undefined || time - unit.fallAt < TROOP_FALL_TIME) continue;
      this.entities.delete(unit.id);
      const team = this.teams[unit.team];
      team.splice(team.indexOf(unit), 1);
      this.soldiers.splice(i, 1);
    }
  }

  deploy(time: number) {
    if (this.generalInterval !== undefined && time + 1e-8 >= this.nextGeneralAt) {
      for (const team of TEAMS) {
        const spawn = this.pendingGenerals[team].shift();
        if (spawn && this.carts[team]?.hp) {
          this.enterGeneral(spawn, time);
        }
      }
      this.nextGeneralAt = time + Math.max(COMBAT_STEP, this.generalInterval);
    }
    if (this.commanders) {
      this.removeFallenRecruits(time);
      const wave = this.level?.waves[this.waveNumber];
      if (wave && time + 1e-8 >= wave.at) {
        this.waveNumber++;
        for (const team of TEAMS) if (this.carts[team]?.hp) {
          const commander = this.commanders[team];
          if (!commander) continue;
          const count = this.summon(team, wave.teams[team], commander.stats.maxAlive, time);
          commander.nextWaveAt = this.level?.waves[this.waveNumber]?.at ?? Infinity;
          if (count) commander.wave = { at: time, count };
        }
      }
      for (const team of TEAMS) this.issueOrders(team, time);
    }
  }
}
