import { ARENA } from '../battle/combat/config.ts';
import { CombatCore } from '../battle/combat/core.ts';
import { createPlayerCombatSetup } from '../battle/combat/formation.ts';
import { DEFENSE_HERO_ATTACK_LINES } from '../battle/combat/hero-attack-range.ts';
import type { HeroSprite } from '../battle/catalog.ts';
import type { SoldierSpawn } from '../battle/combat/model.ts';
import { PASS, TOTAL_ENEMIES } from './config.ts';

const DEFENSE_ARENA = { ...ARENA, top: 106 };
const EPS = 1e-8;

export type DefenseWaves = Pick<typeof PASS, 'firstWaveIn' | 'maxEnemies' | 'eliteGroupSize' | 'moveSpeedByTroop'> & { waves: readonly (typeof PASS.waves[number])[] };

type DefenseRules = { waveElites?: boolean; untimed?: boolean; airdrop?: boolean };

/** Scenario rules only: one player side, enemy batches and defense victory. */
export class ChallengeCombat extends CombatCore {
  declare result?: 'won' | 'lost';
  protected readonly arena = DEFENSE_ARENA;
  waveNumber = 0;
  spawnedEnemies = 0;
  defeatedEnemies = 0;
  lastArrivalAt?: number;
  private waveIndex = 0;
  private nextBatchAt: number;
  readonly totalEnemies: number;
  private batch = 0;
  private spawnedInWave = 0;
  private eliteGroupStart = -1;
  private eliteSlots: number[] = [];
  private readonly waves: DefenseWaves;
  private readonly waveElites: boolean;
  private readonly airdrop: boolean;

  constructor(lineup: readonly SoldierSpawn[], random = Math.random, playerProgression = false,
    waves: DefenseWaves = PASS, bonusHeroes: readonly HeroSprite[] = [], rules: DefenseRules = {}, playerHeroPool?: readonly HeroSprite[]) {
    const setup = createPlayerCombatSetup(lineup, playerProgression, bonusHeroes, playerHeroPool);
    const command = rules.untimed ? { teams: setup.command.teams } : setup.command;
    super({ ...setup, command, heroAttackLines: DEFENSE_HERO_ATTACK_LINES, allowEnemyEliteRecruits: true }, random);
    this.waves = waves;
    this.waveElites = rules.waveElites ?? true;
    this.airdrop = rules.airdrop ?? true;
    this.nextBatchAt = waves.firstWaveIn;
    this.totalEnemies = waves === PASS ? TOTAL_ENEMIES : waves.waves.reduce((count, wave) => count + wave.count, 0);
  }

  get incoming() { return this.waves.waves[this.waveNumber - 1]; }
  get waveCount() { return this.waves.waves.length; }
  get wavesReleased() { return this.waveIndex; }
  get allEnemiesReleased() { return this.waveIndex === this.waves.waves.length; }

  /** Pick one or two slots per group, independent of batch timing and earlier elites still alive. */
  private isScheduledElite(index: number) {
    const start = index - index % this.waves.eliteGroupSize;
    if (start !== this.eliteGroupStart) {
      this.eliteGroupStart = start;
      const size = Math.min(this.waves.eliteGroupSize, this.totalEnemies - start);
      const randomIndex = (length: number) => Math.floor(this.random() * length);
      if (size > 1 && this.random() < .5) {
        const half = Math.floor(size / 2);
        this.eliteSlots = [randomIndex(half), half + randomIndex(size - half)];
      } else {
        this.eliteSlots = [randomIndex(size)];
      }
    }
    return this.eliteSlots.includes(index - start);
  }

  protected beforeAttacks(time: number) {
    if (time + EPS < this.nextBatchAt) return;
    const wave = this.waves.waves[this.waveIndex];
    if (!wave) return;
    const group = wave.batches[this.batch % wave.batches.length];
    const count = Math.min(group.length, wave.count - this.spawnedInWave);
    // Back-pressure keeps big fights playable without dropping batches or dumping a backlog.
    if (this.roster.livingRecruits('enemy') + count > this.waves.maxEnemies) return;
    for (let i = 0; i < count; i++) {
      const { lane, troop } = group[i];
      const centeredLane = lane + (group.length - count) / 2;
      const x = 106 + centeredLane * 126 + (this.random() - .5) * 24;
      const y = -38 - (i % 2) * 34 - this.random() * 25;
      const { hp, damage } = wave.troopStats[troop];
      const elite = this.waveElites && this.isScheduledElite(this.spawnedEnemies + i);
      // Vary landing depth without consuming extra scenario RNG.
      const n = this.spawnedEnemies + i;
      const landY = 185 + (n * 83 % 241);
      const landX = Math.max(DEFENSE_ARENA.left + 16, Math.min(DEFENSE_ARENA.right - 16, x + (n % 3 - 1) * 24));
      const entry = this.airdrop
        ? { startY: y, mergeY: landY, destination: { x: landX, y: landY }, merged: false,
            airdrop: { startX: x, startedAt: time, duration: 3.1 + (n % 4) * .22, sway: (n % 2 ? 1 : -1) * (8 + n % 3 * 4) } }
        : { startY: y, mergeY: 108, destination: { x, y: 138 }, merged: false };
      this.roster.spawnRecruit({ team: 'enemy', troop, x, y }, time, entry,
        { maxHp: hp, damage, moveSpeed: this.waves.moveSpeedByTroop[troop], elite });
    }
    this.waveNumber = this.waveIndex + 1;
    this.spawnedEnemies += count;
    this.spawnedInWave += count;
    this.batch++;
    this.lastArrivalAt = time;
    // Even when changing waves, the next batch follows the current one without a clearance gate.
    this.nextBatchAt = time + wave.interval;
    if (this.spawnedInWave === wave.count) {
      this.waveIndex++;
      this.batch = 0;
      this.spawnedInWave = 0;
    }
  }

  protected get noEnemiesRemain() {
    return !this.roster.livingRecruits('enemy') && !this.projectiles.some(shot => shot.team === 'enemy');
  }

  protected get defenseCleared() { return this.allEnemiesReleased && this.noEnemiesRemain; }

  protected settleStep(_time: number, previousDeaths: number) {
    for (let i = previousDeaths; i < this.deaths.length; i++) {
      if (this.deaths[i].team === 'enemy') this.defeatedEnemies++;
    }
    if (!this.carts.ally.hp) { this.result = 'lost'; return; }
    if (this.defenseCleared) {
      this.result = 'won';
    } else if (this.timeLimitReached) this.result = 'lost';
  }
}
