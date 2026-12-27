import { chooseBotAction, VERSUS_BOTS } from './versus-bots.ts';
import { TEAMS } from '../catalog.ts';
import type { Team } from '../catalog.ts';
import { ARENA, COIN_TIME, COMBAT_STEP, SHELL_IMPACT_TIME } from './config.ts';
import { updateLordHealing } from './lord-skills.ts';
import { collectChargeHits } from './cavalry.ts';
import { applyDamage } from './damage.ts';
import type { BattleResult, Cart, CombatSetup, Commander, Damage, Impact, Projectile, ShellMiss, Soldier, SoldierDeath, Swing } from './model.ts';
import { updateTroopDisplay } from './troop-presentation.ts';
import { moveSoldiers } from './movement.ts';
import { impactPresentationTime } from './presentation.ts';
import type { CombatVisuals } from './presentation.ts';
import { BattleRoster } from './roster.ts';
import { heroCueLife } from './hero-projectile.ts';
import type { HeroAttackLines } from './hero-attack-range.ts';
import type { HeroSkillCue, HeroSkillInterceptor } from './model.ts';
import { heroUltimateReady, HERO_ULTIMATE_RULES, initHeroUltimates, startHeroUltimate } from './hero-ultimate.ts';
import type { HeroUltimateRules } from './hero-ultimate.ts';
import { clearDetachedHeroUltimates, interceptDetachedHeroUltimates, resolveHeroUltimates } from './ultimate-runtime.ts';
import type { DetachedHeroUltimates } from './ultimate-runtime.ts';
import { collectAttacks } from './weapons.ts';
import { ScientistHeroSkills } from './scientist-hero-skills.ts';
import { PlayerProgression, usesProgression } from './player-progression.ts';

/** The shared fixed-step combat loop. Modes provide enemy setup and settlement rules. */
export abstract class CombatCore implements CombatVisuals {
  readonly soldiers: Soldier[];
  readonly carts: Readonly<{ ally: Cart; enemy?: Cart }>;
  readonly commanders?: Readonly<{ ally: Commander; enemy?: Commander }>;
  readonly timeLimit?: number;
  readonly deploymentTime: number;
  readonly heroAttackLines?: HeroAttackLines;
  readonly progressions: Readonly<Partial<Record<Team, PlayerProgression>>>;
  readonly projectiles: Projectile[] = [];
  readonly tornadoes: DetachedHeroUltimates['tornadoes'] = [];
  readonly caoWaves: DetachedHeroUltimates['caoWaves'] = [];
  readonly zhouStrikes: DetachedHeroUltimates['zhouStrikes'] = [];
  readonly swings: Swing[] = [];
  heroSkillCues: HeroSkillCue[] = [];
  impacts: Impact[] = [];
  shellMisses: ShellMiss[] = [];
  deaths: SoldierDeath[] = [];
  result?: BattleResult;
  readonly #roster: BattleRoster;
  readonly #random: () => number;
  protected readonly arena: typeof ARENA = ARENA;
  protected readonly heroUltimateRules: HeroUltimateRules = HERO_ULTIMATE_RULES;
  autoBattle = false;
  private nextAutoThinkAt = 0;
  private tick = 0;
  private readonly scientistHeroes = new ScientistHeroSkills();
  get scientistHeroCrush() { return this.scientistHeroes.visuals; }
  get brawlerFists() { return this.roster.brawlerFists; }

  constructor(setup: CombatSetup, random = Math.random) {
    // Rules contain callbacks, not simulation state; keep snapshots cloneable.
    Object.defineProperty(this, 'heroUltimateRules', { enumerable: false });
    this.#random = random.bind(this);
    this.#roster = new BattleRoster(setup, this.#random);
    const { soldiers, carts, commanders, timeLimit, deploymentTime } = this.roster;
    this.soldiers = soldiers;
    this.carts = carts;
    this.commanders = commanders;
    this.timeLimit = timeLimit;
    this.deploymentTime = deploymentTime;
    this.heroAttackLines = this.roster.heroAttackLines;
    const progressions: Partial<Record<Team, PlayerProgression>> = {};
    for (const team of TEAMS) if (this.carts[team] && usesProgression(setup, team)) {
      progressions[team] = new PlayerProgression(this.roster, this.random(), team,
        team === 'ally' ? setup.bonusHeroes : undefined, team === 'ally' ? setup.playerHeroPool : undefined);
    }
    this.progressions = progressions;
  }

  protected get roster() { return this.#roster; }
  protected get random() { return this.#random; }

  get progression() { return this.progressions.ally; }

  actProgression(team: Team, action: string) {
    return !this.result && (this.progressions[team]?.act(action, this.elapsed) ?? false);
  }

  actHeroUltimate(heroId: string) {
    return !this.result && !this.deploying && startHeroUltimate(this.roster, this.heroUltimateRules, heroId, this.elapsed, this.arena);
  }

  get elapsed() { return this.tick * COMBAT_STEP; }
  get timeLimitReached() { return this.timeLimit !== undefined && this.elapsed >= this.timeLimit; }
  get deploying() { return this.elapsed < this.deploymentTime; }

  protected beforeAttacks(_time: number) {}
  protected heroSkillInterception(_time: number): HeroSkillInterceptor | undefined { return undefined; }

  private consumeExistingHeroSkills(intercept: HeroSkillInterceptor, time: number) {
    let stillFlying = 0;
    for (const shot of this.projectiles) {
      if ((shot.sourceHeroId || shot.heroWave) && intercept(shot.team, shot, shot)) continue;
      this.projectiles[stillFlying++] = shot;
    }
    this.projectiles.length = stillFlying;
    // The story interceptor can change state between contacts: shots, detached ultimates, then channels.
    interceptDetachedHeroUltimates(this, intercept, time);
    for (const unit of this.soldiers) if (unit.thunderCast && unit.hp) {
      const origin = { x: unit.x, y: unit.y - 54 };
      if (intercept(unit.team, origin)) { unit.thunderCast = undefined; unit.thunderRecoverUntil = time + .20; }
    }
  }
  protected appendModeDamage(_damage: Damage[], _time: number) {}
  protected abstract settleStep(time: number, previousDeaths: number): void;

  step() {
    if (this.result) return;
    this.tick++;
    const time = this.elapsed;
    if (this.deploying) return;

    if (this.autoBattle && this.progression && time >= this.nextAutoThinkAt) {
      this.nextAutoThinkAt = time + .5;
      const action = chooseBotAction(VERSUS_BOTS[0], this.progression);
      if (action) this.actProgression('ally', action);
    }
    this.roster.deploy(time);
    this.beforeAttacks(time);
    this.scientistHeroes.prepare(this.roster, time, this.arena);
    const intercept = this.heroSkillInterception(time);
    if (intercept) this.consumeExistingHeroSkills(intercept, time);
    const ultimateRules = this.heroUltimateRules;
    const hasUltimates = Object.keys(ultimateRules).length > 0;
    if (hasUltimates) initHeroUltimates(this.roster, ultimateRules, time);
    if (this.autoBattle && hasUltimates) {
      for (const unit of this.roster.teams.ally) {
        const energy = unit.heroUltimate;
        if (heroUltimateReady(energy, time)) this.actHeroUltimate(unit.id);
      }
    }
    const { attacks, charges } = moveSoldiers(this.roster, time, this.arena);
    this.shellMisses = this.shellMisses.filter(miss => time - miss.at < SHELL_IMPACT_TIME);
    this.heroSkillCues = this.heroSkillCues.filter(cue => cue.kind !== 'chain' && time - cue.at < heroCueLife(cue));
    const damage = collectAttacks(this.roster, attacks, this.projectiles, this.swings, this.shellMisses, time, this.arena, this.heroSkillCues, intercept);
    damage.push(...collectChargeHits(charges, this.swings, time));
    updateLordHealing(this.roster, time);
    this.appendModeDamage(damage, time);
    this.scientistHeroes.advance(this.roster, time, damage, intercept);
    this.impacts = this.impacts.filter(hit => time - hit.at < impactPresentationTime(hit));
    this.deaths = this.deaths.filter(death => time - death.at < COIN_TIME);
    const previousDeaths = this.deaths.length;
    applyDamage(damage, this.impacts, this.deaths, this.shellMisses, time, this.random);
    resolveHeroUltimates(this.roster, this, hasUltimates ? ultimateRules : undefined, time, this.arena, this.random, intercept);
    for (const team of TEAMS) this.progressions[team]?.collect(this.deaths, previousDeaths);
    updateTroopDisplay(this.soldiers, time);
    this.settleStep(time, previousDeaths);
    if (this.result) {
      clearDetachedHeroUltimates(this);
      this.scientistHeroes.clear();
      this.brawlerFists.length = 0;
      for (const side of Object.values(this.progressions)) side.cards = [];
    }
  }
}
