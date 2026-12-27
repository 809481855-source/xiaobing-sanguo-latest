import { DEMON_LUBU_ENTRANCE, demonLubuEntrancePose } from './demon-lubu-entrance.ts';
import { BRAWLER_HERO } from '../battle/combat/brawler-punch.ts';
import { BRAWLER_ENTRANCE, brawlerLeapPose } from './brawler-entrance.ts';
import type { BrawlerLanding } from './brawler-entrance.ts';
import { BrawlerSlam } from './brawler-slam.ts';
import { DemonLubuSkills } from './demon-lubu-skills.ts';
import { STANDARD_HERO_POOL } from '../battle/combat/heroes.ts';
import { RESCUE_LANDING_TIME, SCIENTIST_RESCUE } from './scientist-rescue.ts';
import type { StoryRescue } from './scientist-rescue.ts';
import { STORY_TERRAIN } from './assets.ts';
import { bossHitCoinReward } from './boss-coin-rewards.ts';
import { readStoryBossHpOverrides, STORY_BOSS_HP } from './boss-health.ts';
import type { StoryBossHpKey, StoryBossHpOverrides } from './boss-health.ts';
import { DESIGN } from '../battle/catalog.ts';
import type { HeroSprite, Troop } from '../battle/catalog.ts';
import { COIN_TIME } from '../battle/combat/config.ts';
import type { BossHitCoinDrop } from '../battle/combat/presentation.ts';
import { ScientistRift } from '../battle/combat/scientist-rift.ts';
import { ScientistCrush } from '../battle/combat/scientist-crush.ts';
import { refreshScientistTargetLock, ScientistBlink } from '../battle/combat/scientist-blink.ts';
import type { Damage, HeroSkillInterceptor, Soldier, SoldierSpawn } from '../battle/combat/model.ts';
import { ChallengeCombat } from '../challenge/combat.ts';
import { PASS } from '../challenge/config.ts';
import { ChallengeState } from '../challenge/state.ts';

export const SCIENTIST = 'hero-scientist' satisfies HeroSprite;
export const STORY_SAVE_KEY = 'xiaobing.story.scientist.v1';

/** First episode: scenario-only tuning. HP, damage and speed are actual combat values. */
export const LAB_EPISODE = {
  id: 'lost-laboratory', title: '失落实验室', boss: '科学怪人', chapter: '第一章', reward: SCIENTIST, background: STORY_TERRAIN.scientist,
  recruitChance: .35,
  waves: { ...PASS, maxEnemies: 24, waves: [
    { ...PASS.waves[0], name: '失控守卫', count: 12 },
    { ...PASS.waves[1], name: '实验体涌出', count: 14 },
  ] },
  elite: { count: 2, escorts: 3, candidates: ['guard', 'lancer', 'cavalry', 'archer'] as readonly Troop[] },
  firstForm: { troop: 'archer', maxHp: STORY_BOSS_HP.scientistFirst, damage: 32 },
  secondForm: { troop: 'guard', maxHp: STORY_BOSS_HP.scientistSecond, damage: 52 },
  bossEntrance: { x: DESIGN.width / 2, startY: -16, centerY: DESIGN.height / 2, moveSpeed: 120, radius: 31 },
  bossArrivalDelay: .85, transformDelay: 1.1,
} as const;

export const BRAWLER_EPISODE = {
  id: 'shattered-arena', title: '崩裂斗场', boss: '狂拳怪人', chapter: '第二章', reward: BRAWLER_HERO, background: STORY_TERRAIN.brawler,
  recruitChance: 1,
  waves: { ...LAB_EPISODE.waves, waves: [
    { ...LAB_EPISODE.waves.waves[0], name: '斗场守卫', count: 12 },
    { ...LAB_EPISODE.waves.waves[1], name: '狂潮来袭', count: 16 },
  ] },
  elite: LAB_EPISODE.elite,
  firstForm: { troop: 'guard', maxHp: STORY_BOSS_HP.brawler, damage: 110 },
  bossEntrance: { ...LAB_EPISODE.bossEntrance, radius: 37 },
  bossArrivalDelay: LAB_EPISODE.bossArrivalDelay,
} as const;

// Provisional third-chapter tuning; player combat continues to use the shared setup.
export const DEMON_LUBU_EPISODE = {
  id: 'demon-lubu', title: '魔焰虎牢', boss: '魔化吕布', chapter: '第三章', reward: 'hero-lu-bu', background: STORY_TERRAIN.demonLubu,
  recruitChance: 1,
  waves: { ...LAB_EPISODE.waves, waves: [
    { ...LAB_EPISODE.waves.waves[0], name: '虎牢守军', count: 14 },
    { ...LAB_EPISODE.waves.waves[1], name: '魔化先锋', count: 16 },
  ] },
  elite: LAB_EPISODE.elite,
  firstForm: { troop: 'guard', maxHp: STORY_BOSS_HP.demonLubu, damage: 120 },
  bossEntrance: { ...LAB_EPISODE.bossEntrance, centerY: 550, radius: 40 },
  bossArrivalDelay: LAB_EPISODE.bossArrivalDelay,
} as const;

export const STORY_EPISODES = [LAB_EPISODE, BRAWLER_EPISODE, DEMON_LUBU_EPISODE] as const;
export type StoryEpisode = typeof STORY_EPISODES[number];
type ChapterStage = 'soldiers' | 'elites' | 'arrival' | 'form-one' | 'transform' | 'form-two' | 'rescue';
export type StoryOutcome = 'recruited' | 'healed' | 'already-recruited';

export class StoryCombat extends ChallengeCombat {
  stage: ChapterStage = 'soldiers';
  boss?: Soldier;
  readonly bossHitCoins: BossHitCoinDrop[] = [];
  bossRescue?: StoryRescue;
  get brawlerRescue() { return this.bossRescue?.actor === 'brawler' ? this.bossRescue : undefined; }
  private entranceLanding?: BrawlerLanding;
  private readonly slam = new BrawlerSlam();
  readonly demonLubuSkills = new DemonLubuSkills();
  get demonLubuBossId() { return this.episode.id === 'demon-lubu' ? this.boss?.id : undefined; }
  get brawlerSlam() { return this.slam.cast; }
  get brawlerLanding() { return this.slam.landing ?? this.entranceLanding; }
  get brawlerJumpEffects() { return this.entranceLanding ? [this.entranceLanding, ...this.slam.effects] : this.slam.effects; }
  get demonLubuEntrance() {
    if (this.episode.id !== 'demon-lubu' || this.stage !== 'arrival' || this.result) return undefined;
    const { x, centerY: y } = this.episode.bossEntrance;
    return demonLubuEntrancePose(this.elapsed - this.transitionAt, x, y);
  }
  get brawlerLeap() {
    if (this.episode.id !== 'shattered-arena' || this.stage !== 'arrival' || this.result) return undefined;
    const { x, centerY: y } = this.episode.bossEntrance;
    return brawlerLeapPose(this.elapsed - this.transitionAt, { x, y });
  }
  private zombieSerial = 0;
  private brawlerMinionSerial = 0;
  private demonMinionSerial = 0;
  private markStoryMinion(unit: Soldier) {
    if (this.episode.id === 'lost-laboratory')
      unit.storyZombie = this.zombieSerial++ % 2 ? 'technician' : 'researcher';
    else if (this.episode.id === 'shattered-arena')
      unit.storyBrawlerMinion = this.brawlerMinionSerial++ % 2 ? 'guard' : 'boxer';
    else if (this.episode.id === 'demon-lubu')
      unit.storyDemonMinion = this.demonMinionSerial++ % 2 ? 'halberd' : 'shield';
  }
  private transitionAt = 0;
  private readonly blink = new ScientistBlink();
  readonly scientistCrush = new ScientistCrush();
  readonly scientistRift = new ScientistRift();
  readonly episode: StoryEpisode;
  private readonly bossHp: StoryBossHpOverrides;

  constructor(lineup: readonly SoldierSpawn[], random: () => number, progression: boolean,
    episode: StoryEpisode, bonusHeroes: readonly HeroSprite[], playerHeroPool?: readonly HeroSprite[], bossHp?: StoryBossHpOverrides) {
    super(lineup, random, progression, episode.waves, bonusHeroes, { waveElites: false, untimed: true, airdrop: episode.id === 'demon-lubu' }, playerHeroPool);
    this.episode = episode;
    this.bossHp = readStoryBossHpOverrides(bossHp);
  }

  /** Uncontested entrance pose; the actual combat actor is added only at center. */
  get bossApproach() {
    if (this.episode.id !== 'lost-laboratory' || this.stage !== 'arrival' || this.result || this.elapsed < this.transitionAt) return undefined;
    const age = this.elapsed - this.transitionAt;
    const { x, startY, centerY, moveSpeed } = this.episode.bossEntrance;
    const brake = .34;
    const brakingFor = Math.max(0, age - ((centerY - startY) / moveSpeed - brake / 2));
    const y = brakingFor >= brake ? centerY : Math.min(centerY, startY + moveSpeed * (age - brakingFor ** 2 / (2 * brake)));
    return { x, y, age, startY, centerY };
  }

  get objectiveCount() { return this.totalEnemies + this.episode.elite.count + this.episode.elite.escorts + (this.episode.id === 'lost-laboratory' ? 2 : 1); }
  get stageLabel() {
    switch (this.stage) {
      case 'soldiers': return `第${Math.max(1, this.waveNumber)}波`;
      case 'elites': return '精英出现';
      case 'arrival': return '首领将至';
      case 'form-one': return this.episode.id === 'lost-laboratory' ? '首领 · 一' : `首领 · ${this.episode.boss}`;
      case 'rescue': return '治愈首领';
      case 'transform': return '首领变身';
      case 'form-two': return '首领 · 二';
    }
  }

  private spawnBoss(form: 1 | 2, time: number) {
    const { x, centerY: y, radius } = this.episode.bossEntrance;
    const episode = this.episode;
    if (episode.id === 'demon-lubu') {
      const { troop, ...stats } = episode.firstForm;
      this.boss = this.roster.spawnStoryBoss({ troop, storyBossForm: 1, anchored: true, x, y },
        { ...stats, maxHp: this.bossHp.demonLubu ?? stats.maxHp, radius, elite: false });
      this.boss.readyAt = Infinity; // Casts own this provisional boss; no unrelated guard attack.
      this.stage = 'form-one'; this.demonLubuSkills.begin(time, { x, y }); return;
    }
    if (episode.id === 'shattered-arena') {
      const { troop, ...stats } = episode.firstForm;
      this.boss = this.roster.spawnStoryBoss({ troop, hero: BRAWLER_HERO, storyBossForm: 1, anchored: true, x, y },
        { ...stats, maxHp: this.bossHp.brawler ?? stats.maxHp, radius, elite: false });
      this.boss.stats = { ...this.boss.stats, windup: .12, cooldown: .20 };
      this.stage = 'form-one';
      this.slam.begin(time, { x, y });
      return;
    }
    const { troop, ...stats } = form === 1 ? episode.firstForm : episode.secondForm;
    const key: StoryBossHpKey = form === 1 ? 'scientistFirst' : 'scientistSecond';
    this.boss = this.roster.spawnRecruit({ team: 'enemy', troop, storyBossForm: form, anchored: true, x, y },
      time, undefined, { ...stats, maxHp: this.bossHp[key] ?? stats.maxHp, radius, elite: false });
    this.stage = form === 1 ? 'form-one' : 'form-two';
    this.blink.beginForm(time);
    this.scientistCrush.beginForm(time);
    if (form === 2) this.scientistRift.beginForm(time);
  }

  private prepareBossSkills(boss: Soldier, time: number) {
    // Only one cast owns the actor at a time; an already launched orb has its own lifetime.
    if (!boss.scientistCrush) this.blink.prepare(boss, time, this.roster, this.arena);
    if (!boss.scientistCast) this.scientistCrush.prepare(boss, time, this.roster);
  }

  protected override beforeAttacks(time: number) {
    if (this.boss) refreshScientistTargetLock(this.boss, time);
    switch (this.stage) {
      case 'soldiers':
        {
          const previousCount = this.soldiers.length;
          super.beforeAttacks(time);
          for (const unit of this.soldiers.slice(previousCount))
            if (unit.team === 'enemy' && !unit.hero && !unit.storyBossForm) this.markStoryMinion(unit);
        }
        // Chapter three overlaps the elite group with the tail of the final wave.
        // The boss still waits for every enemy and projectile to clear.
        const readyForElites = this.episode.id === 'demon-lubu'
          ? this.roster.livingRecruits('enemy') <= 4
          : this.noEnemiesRemain;
        if (this.allEnemiesReleased && readyForElites) {
          const { count, escorts, candidates } = this.episode.elite;
          const wave = this.episode.waves.waves[this.episode.waves.waves.length - 1];
          for (let i = 0; i < count + escorts; i++) {
            const elite = i < count;
            const troop = candidates[Math.floor(this.random() * candidates.length)];
            // Alternate elite and escort lanes while retaining both named elite units.
            const lane = elite ? i * 4 : i - 1;
            const unit = this.spawnDefenseRecruit(troop, lane, i, this.totalEnemies + i, time, wave.troopStats[troop], elite);
            this.markStoryMinion(unit);
          }
          this.stage = 'elites';
        }
        break;
      case 'elites':
        if (this.noEnemiesRemain) { this.stage = 'arrival'; this.transitionAt = time + this.episode.bossArrivalDelay; }
        break;
      case 'arrival':
        if (this.episode.id === 'demon-lubu') {
          if (time + 1e-8 >= this.transitionAt + DEMON_LUBU_ENTRANCE.duration) this.spawnBoss(1, time);
        } else if (this.episode.id === 'shattered-arena') {
          const age = time - this.transitionAt;
          const { x, centerY: y } = this.episode.bossEntrance;
          if (!this.entranceLanding && age + 1e-8 >= BRAWLER_ENTRANCE.flight) this.entranceLanding = { x, y, at: time };
          if (age + 1e-8 >= BRAWLER_ENTRANCE.flight + BRAWLER_ENTRANCE.settle) this.spawnBoss(1, time);
        } else if (this.bossApproach?.y === this.episode.bossEntrance.centerY) this.spawnBoss(1, time);
        break;
      case 'form-one':
        if (this.episode.id === 'demon-lubu') break;
        if (this.episode.id === 'shattered-arena') {
          if (this.boss) this.slam.prepare(this.boss, time, this.roster, this.random);
          break;
        }
        if (this.boss?.hp === 0) {
          this.boss.scientistCast = undefined;
          this.boss.scientistCrush = undefined;
          this.stage = 'transform'; this.transitionAt = time + this.episode.transformDelay;
        } else if (this.boss) this.prepareBossSkills(this.boss, time);
        break;
      case 'form-two':
        if (this.boss) {
          const boss = this.boss, rift = this.scientistRift;
          rift.prepare(boss, time, this.roster, !!(boss.scientistCast || boss.scientistCrush ||
            (this.scientistCrush.flight && !this.scientistCrush.flight.end)));
          rift.absorbTroops(this.roster, time);
          if (!rift.busy && !rift.burst) this.prepareBossSkills(boss, time);
        }
        break;
      case 'transform':
        if (time >= this.transitionAt) this.spawnBoss(2, time);
        break;
    }
  }

  protected override heroSkillInterception(time: number): HeroSkillInterceptor | undefined {
    if (!this.scientistRift.intercepting(time)) return undefined;
    return (team, from, shot) => this.scientistRift.swallowSkill(team, from, time, shot);
  }

  protected override appendModeDamage(damage: Damage[], time: number) {
    if (this.episode.id === 'demon-lubu') {
      if (this.boss) this.demonLubuSkills.advance(this.boss, this.roster, time, damage);
      return;
    }
    if (this.episode.id === 'shattered-arena') {
      if (this.boss) this.slam.resolve(this.boss, time, this.roster, damage);
      return;
    }
    this.scientistCrush.advance(damage, time, this.roster);
    if (!this.boss) return;
    this.scientistRift.explode(this.boss, this.roster, damage, time);
    const strike = this.blink.strike(this.boss, time, this.roster);
    if (strike) damage.push(strike);
  }

  private collectBossHitCoins(time: number) {
    const drops = this.bossHitCoins;
    let expired = 0;
    while (expired < drops.length && time >= drops[expired].at + COIN_TIME) expired++;
    if (expired) drops.splice(0, expired);
    const { boss, progression } = this;
    if (!progression || !boss || boss.team !== 'enemy' || (this.stage !== 'form-one' && this.stage !== 'form-two')) return;
    // Process this tick's applied contacts in order; misses and overkill never enter the queue.
    const impacts = this.impacts;
    let start = impacts.length, lastBossHit = -1;
    while (start > 0 && impacts[start - 1].at === time) {
      const hit = impacts[--start];
      if (lastBossHit < 0 && hit.targetId === boss.id) lastBossHit = start;
    }
    if (lastBossHit < 0) return;
    for (let i = start; i < impacts.length; i++) {
      const hit = impacts[i];
      if (hit.targetId !== boss.id || hit.team !== 'ally' || hit.damage <= 0) continue;
      const id = `${boss.id}:hit:${time}:${i}`;
      const reward = bossHitCoinReward(`${this.episode.id}:${id}`);
      drops.push({ id, x: boss.x, y: boss.y, at: time, coins: reward.coins });
      progression.coins += reward.coins;
      if (reward.burst) {
        drops.push({ id: `${id}:burst`, x: boss.x, y: boss.y, at: time, coins: reward.burst,
          burst: { bossId: boss.id, lift: hit.visualLift ?? 0, delay: 0 } });
        progression.coins += reward.burst;
      }
    }
  }

  protected override settleStep(time: number, previousDeaths: number) {
    this.collectBossHitCoins(time);
    if (this.episode.id === 'demon-lubu' && this.boss) this.demonLubuSkills.afterDamage(this.boss, this.roster, time);
    super.settleStep(time, previousDeaths);
    if (!this.result) return;
    if (this.result === 'won' && this.boss) {
      const { x, y, brawlerJumpLift } = this.boss;
      this.stage = 'rescue';
      this.bossRescue = { x, y, at: time, actor: this.episode.id === 'demon-lubu' ? 'demon-lubu' : this.episode.id === 'shattered-arena' ? 'brawler' : 'scientist',
        bossId: this.boss.id, airborneLift: brawlerJumpLift };
      this.projectiles.length = 0;
      this.heroSkillCues.length = 0;
      this.swings.length = 0;
    }
    this.slam.clear(this.boss);
    this.demonLubuSkills.clear();
    this.entranceLanding = undefined;
    this.scientistCrush.clear();
    this.scientistRift.clear();
    if (this.boss) {
      this.boss.scientistCast = undefined;
      this.boss.scientistCrush = undefined;
      this.boss.riftChanneling = undefined;
      this.boss.scientistUntargetableUntil = undefined;
    }
  }

  protected override get defenseCleared() {
    return this.stage === (this.episode.id === 'lost-laboratory' ? 'form-two' : 'form-one') && this.boss?.hp === 0;
  }
}

export class StoryState extends ChallengeState {
  declare combat: StoryCombat;
  outcome?: StoryOutcome;
  readonly episode: StoryEpisode;
  private readonly bonusHeroes: readonly HeroSprite[];
  private readonly unlock: () => void;
  private readonly rewardRandom: () => number;
  private rescueTime = 0;
  private get rescueEnd() { return SCIENTIST_RESCUE.end + (this.combat.bossRescue?.airborneLift ? RESCUE_LANDING_TIME : 0); }
  get rescuing() { return !!this.combat.bossRescue && this.rescueTime < this.rescueEnd; }
  override get debrisTime() { return super.debrisTime + this.rescueTime; }
  override get animating() { return this.rescuing ? this.phase === 'running' : super.animating; }

  constructor(episode: StoryEpisode, bonusHeroes: readonly HeroSprite[], unlock: () => void, random = Math.random, rewardRandom = Math.random,
    playerHeroPool?: readonly HeroSprite[], bossHp?: StoryBossHpOverrides) {
    super(random, true, bonusHeroes, (lineup, rng, progression) =>
      new StoryCombat(lineup, rng, progression, episode, bonusHeroes, playerHeroPool, bossHp));
    this.episode = episode;
    this.bonusHeroes = bonusHeroes;
    this.unlock = unlock;
    this.rewardRandom = rewardRandom;
  }

  override action(action: Parameters<ChallengeState['action']>[0]) {
    if (this.rescuing && this.phase === 'running' && action !== 'pause') return false;
    const previous = this.combat;
    const changed = super.action(action);
    if (previous !== this.combat) { this.outcome = undefined; this.rescueTime = 0; }
    return changed;
  }

  override advance(dt: number) {
    if (this.rescuing) {
      if (this.phase !== 'running') return;
      this.rescueTime = Math.min(this.rescueEnd, this.rescueTime + Math.min(dt, .25));
      if (this.rescuing) return;
      this.phase = 'won';
    } else {
      super.advance(dt);
      if (this.phase === 'won' && this.rescuing) {
        this.phase = 'running';
        return;
      }
    }
    if (this.phase !== 'won' || this.outcome) return;
    this.outcome = (this.bonusHeroes.includes(this.episode.reward) || STANDARD_HERO_POOL.includes(this.episode.reward)) ? 'already-recruited'
      : this.rewardRandom() < this.episode.recruitChance ? 'recruited' : 'healed';
    if (this.outcome === 'recruited') this.unlock();
  }
}
