import type { DemonLubuSkills } from '../../story/demon-lubu-skills.ts';
import type { BrawlerFist } from './brawler-fist.ts';
import type { BrawlerLanding, BrawlerLeapPose } from '../../story/brawler-entrance.ts';
import type { BrawlerSlamCast } from '../../story/brawler-slam.ts';
import type { StoryRescue } from '../../story/scientist-rescue.ts';
import type { ScientistRiftVisual } from './scientist-rift.ts';
import type { ScientistCrushVisual } from './scientist-crush.ts';
import type { ZhouStrike } from './zhou-yu-ultimate.ts';
import type { CaoWaveVisual } from './cao-cao-ultimate.ts';
import type { GuanYuTornado } from './hero-ultimate.ts';
import type { Team } from '../catalog.ts';
import type { PlayerProgression } from './player-progression.ts';
import type { Phase } from '../layout.ts';
import { COIN_TIME, DAMAGE_NUMBER_TIME, HIT_TIME, SHELL_IMPACT_TIME } from './config.ts';
import type { BattleResult, CombatBoard, HeroSkillCue, Impact, Pos, Projectile, ShellMiss, SoldierDeath, Swing } from './model.ts';

export type BossHitCoinDrop = Readonly<Pos & { id: string; at: number; coins: number;
  burst?: Readonly<{ bossId: string; lift: number; delay: number }> }>;

export const BOSS_COIN_SHOWER_TIME = 1.54;
export const bossCoinVisualAt = (drop: BossHitCoinDrop) => drop.at + (drop.burst?.delay ?? 0);

/** Read-only data needed by the shared field renderer and combat audio. */
export type CombatVisuals = Pick<CombatBoard, 'carts' | 'soldiers' | 'commanders' | 'heroAttackLines'> & {
  readonly elapsed: number;
  readonly progression?: Pick<PlayerProgression, 'isSlotOpen'> & Partial<Pick<PlayerProgression, 'slotUnlocks'>>;
  readonly progressions?: Readonly<Partial<Record<Team, Pick<PlayerProgression, 'isSlotOpen'>>>>;
  readonly deploying: boolean;
  readonly deploymentTime: number;
  readonly projectiles: readonly Projectile[];
  readonly tornadoes?: readonly GuanYuTornado[];
  readonly caoWaves?: readonly CaoWaveVisual[];
  readonly zhouStrikes?: readonly Readonly<ZhouStrike>[];
  readonly heroSkillCues?: readonly HeroSkillCue[];
  readonly impacts: readonly Impact[];
  readonly shellMisses: readonly ShellMiss[];
  readonly swings: readonly Swing[];
  readonly deaths: readonly SoldierDeath[];
  readonly bossHitCoins?: readonly BossHitCoinDrop[];
  readonly result?: BattleResult;
  readonly scientistCrush?: ScientistCrushVisual;
  readonly scientistHeroCrush?: readonly ScientistCrushVisual[];
  readonly brawlerFists?: readonly BrawlerFist[];
  readonly scientistRift?: ScientistRiftVisual;
  readonly brawlerSlam?: BrawlerSlamCast;
  readonly brawlerLeap?: BrawlerLeapPose;
  readonly brawlerLanding?: BrawlerLanding;
  readonly brawlerJumpEffects?: readonly BrawlerLanding[];
  readonly bossRescue?: StoryRescue;
  readonly demonLubuEntrance?: ReturnType<typeof import('../../story/demon-lubu-entrance.ts').demonLubuEntrancePose>;
  readonly demonLubuSkills?: DemonLubuSkills;
  readonly demonLubuBossId?: string;
  readonly bossApproach?: Pos & { age: number; startY: number; centerY: number };
  readonly orderVolley?: Pos & { at: number; fireAt: number; resolved: boolean };
};

export type FieldState = {
  readonly combat: CombatVisuals;
  readonly combatFrameRemainder?: number;
  readonly phase: Phase;
  readonly elapsed: number;
  readonly debrisTime: number;
  readonly compactEffects: boolean;
  readonly rangePreviewHeroId?: string;
  readonly eliteEnemyEffects?: boolean;
};

// Keep the shared hit record until both the impact effect and its popup have expired.
export function impactPresentationTime({ kind }: Pick<Impact, 'kind'>) {
  return Math.max(DAMAGE_NUMBER_TIME, kind === 'shell' ? SHELL_IMPACT_TIME : HIT_TIME);
}

export function coinDropActive(state: FieldState, death: SoldierDeath) {
  const time = state.debrisTime;
  return time >= death.at && time < death.at + COIN_TIME && (state.combat.progression ? (death.coins ?? 0) > 0
    : !state.compactEffects || death.team === 'enemy');
}

export function hasActiveCoinDrops(state: FieldState) {
  const { deaths, bossHitCoins } = state.combat;
  return deaths.some(death => coinDropActive(state, death)) ||
    (bossHitCoins?.some(drop => drop.burst
      ? state.debrisTime < bossCoinVisualAt(drop) + BOSS_COIN_SHOWER_TIME
      : coinDropActive(state, drop)) ?? false);
}
