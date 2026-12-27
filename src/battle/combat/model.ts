import type { ScientistCrushCast } from './scientist-crush.ts';
import type { ScientistCast } from './scientist-blink.ts';
import type { HeroUltimateState } from './hero-ultimate.ts';
import type { TroopDisplay } from './troop-presentation.ts';
import type { NewRecruitKind } from '../new-recruits.ts';
import type { CartPart, HeroSprite, Team, Troop } from '../catalog.ts';
import type { CannonStats, CommanderStats, Muzzle, ShellTint, TroopStats } from './config.ts';
import type { AttackStyle, HeroAttackStyle } from './attack-style.ts';
import type { LevelPlan } from './level.ts';
import type { HeroAttackLines } from './hero-attack-range.ts';
import type { ShellFlight, ShellLanding } from './shell-arc.ts';
import type { BrawlerFist } from './brawler-fist.ts';
import type { GuanYuFollowUp, JadeSlashStage } from './normal-skills/guan-yu.ts';

export type Pos = { x: number; y: number };
export type RecruitEntry = { startY: number; mergeY: number; destination: Pos; merged: boolean;
  /** Challenge enemy-only drop. Its clock is simulation time, so pause freezes the descent. */
  airdrop?: { startX: number; startedAt: number; duration: number; sway: number };
};
export type Body = Pos & { id: string; team: Team; radius: number; hp: number; maxHp: number; hpLoss?: { from: number; at: number } };
export type Soldier = Body & {
  kind: 'soldier'; troop: Troop; hero?: HeroSprite; storyBossForm?: 1 | 2; heroLevel?: number; stats: Readonly<TroopStats>;
  storyZombie?: 'researcher' | 'technician'; // Story-laboratory appearance only.
  storyBrawlerMinion?: 'boxer' | 'guard'; // Arena story appearance only.
  storyDemonMinion?: 'shield' | 'halberd'; // Third-chapter enemy appearance only.
  targetId?: string;
  heroUltimate?: HeroUltimateState;
  scientistCrush?: ScientistCrushCast; // Story enemy windup/recovery.
  riftChanneling?: boolean;
  brawlerSlamming?: boolean;
  brawlerJumpLift?: number;
  brawlerPunchAt?: number;
  brawlerPunchTarget?: Pos; // Second-form story cast holds its authored front-facing pose.
  scientistCast?: ScientistCast; // Owns the actor's attacks until it returns.
  scientistUntargetableUntil?: number; // Boss-only blink lock grace; does not stop damage.
  mode: 'idle' | 'chasing' | 'windup' | 'fallen';
  aimX: number; aimY: number;
  swingAt?: number; readyAt: number; strikeUntil: number;
  strikeDirection?: Direction; // Release direction for directional actor art; never affects targeting.
  thunderCast?: { startedAt: number; until: number; nextPulseAt: number; targets: string[] };
  thunderRecoverUntil?: number; // Fourth attack cel only; not an attack/cooldown deadline.
  fallAt?: number;
  walkDistance?: number;
  troopDisplay?: TroopDisplay; // Fixed-step rendering cues only; never used by combat AI.
  lastMove?: Pos; // Voluntary displacement this step, before crowd separation.
  recruitedAt?: number;
  elite?: boolean;
  /** Independent test recruit identity, separate from the legacy hero combat role. */
  recruitKind?: NewRecruitKind;
  /** Airborne units can be engaged by ranged attacks and ordinary cavalry. */
  airborne?: boolean;
  anchored?: boolean; // Can aim and attack, but holds its ground under pursuit and impacts.
  entry?: RecruitEntry;
  enteredAt?: number;
  airdropLandedAt?: number;
  heroSummonedAt?: number; // Initial deployment or real recruitment, not an upgrade/revival.
  heroUpgradedAt?: number; // Cosmetic timestamp of a successful hero-card upgrade.
  healedAt?: number;
  healthBarUntil?: number;
  shieldUntil?: number;
  charge?: { targetId: string; until: number };
  chargeReadyAt?: number;
  knockback?: Direction & { at: number; duration?: number; distance?: number; lift?: number };
  raidLane?: number;
};
export type Cannon = {
  stats: CannonStats;
  readyAt: number;
  muzzleIndex: number;
  aim?: { targetId: string; fireAt: number };
  flash?: Muzzle & Direction & { at: number };
  /** Ground position at release (not the barrel or the shell's initial trajectory). */
  shotTarget?: Readonly<Pos>;
};
export type CartDebris = { sprite: CartPart; at: number };
export type Cart = Body & { kind: 'cart'; cannon?: Cannon; debris: CartDebris[] };
export type Target = Soldier | Cart;
/** Entity view shared by movement and weapons; a faction need not have a cart. */
export type CombatBoard = {
  readonly brawlerFists?: BrawlerFist[];
  /** Last real hero-skill release, shared by both sides of this battle. */
  heroLastReleaseAt?: number;
  jadeFollowUps?: GuanYuFollowUp[];
  readonly soldiers: readonly Soldier[];
  readonly carts: Readonly<Partial<Record<Team, Cart>>>;
  readonly teams: Readonly<Record<Team, readonly Soldier[]>>;
  readonly entities: ReadonlyMap<string, Target>;
  readonly level?: LevelPlan;
  readonly heroAttackLines?: HeroAttackLines;
  readonly commanders?: Readonly<Partial<Record<Team, Commander>>>;
};
export type SoldierSpawn = Pos & { id: string; team: Team; troop: Troop; hero?: HeroSprite; storyBossForm?: 1 | 2; maxHp?: number; raidLane?: number; airborne?: boolean; anchored?: boolean };
type CartSpawn = Readonly<Pos & { radius: number; maxHp: number; cannon?: CannonStats }>;
export type CombatSetup = {
  soldiers: readonly SoldierSpawn[];
  deploymentTime?: number;
  generalInterval?: number;
  playerProgression?: boolean;
  bonusHeroes?: readonly HeroSprite[];
  playerHeroPool?: readonly HeroSprite[]; // Explicit allied recruit pool; never applies to the opponent.
  enemyProgression?: boolean;
  allowEnemyEliteRecruits?: boolean; // PvE waves may explicitly schedule elite enemies.
  level?: LevelPlan;
  heroAttackLines?: HeroAttackLines;
  command?: Readonly<{ teams: Readonly<{ ally: CommanderStats; enemy?: CommanderStats }>; timeLimit?: number }>;
  carts: Readonly<{ ally: CartSpawn; enemy?: CartSpawn }>;
};
export type Formation = CombatSetup & {
  command?: Readonly<{ teams: Readonly<Record<Team, CommanderStats>>; timeLimit: number }>;
  carts: Readonly<Record<Team, CartSpawn>>;
};
type CommandSignal = { at: number; count: number };
export type LordSkills = {
  nextHealAt: number;
  heal?: CommandSignal;
  lastVolleyAt?: number; secondShell?: { at: number; expiresAt: number };
};
export type Commander = {
  stats: CommanderStats; nextWaveAt: number; nextSkillAt: number;
  wave?: CommandSignal; skill?: CommandSignal; lord?: LordSkills;
};
export type Direction = { dirX: number; dirY: number };
/** Frozen facing and foot position for the released hero art; never used for hit tests. */
export type HeroCast = Readonly<Pos & Direction & { hero: HeroSprite; targetDistance: number; projectileY: number }>;
/** Render-only phase inherited when a red main wave splits into smaller ones. */
export type HeroSpinPhase = Readonly<{ age: number; bearing: number }>;
export type HeroWave = {
  style: HeroAttackStyle; limit: number; origin: Pos; variant: 'main' | 'split'; canHitCart: boolean;
  hits: Set<string>; grazed?: Set<string>; spin?: HeroSpinPhase; jadeStage?: JadeSlashStage;
};
export type HeroTrailSnapshot = Readonly<{ speed: number; traveled: number; split: boolean; spin?: HeroSpinPhase; jadeStage?: JadeSlashStage }>;
export type HeroSkillCue = Pos & Direction & { style: HeroAttackStyle; at: number } & (
  { kind: 'beam'; length: number } | { kind: 'burst'; radius: number } |
  { kind: 'chain'; depthY: number; startedAt: number; until: number; nodes: readonly Pos[] } |
  { kind: 'muzzle'; depthY: number; jadeStage?: JadeSlashStage } | { kind: 'dissolve'; core: boolean; trail?: HeroTrailSnapshot }
);
/** Called before a hero ability enters damage/projectile simulation. */
export type HeroSkillInterceptor = (team: Team, origin: Pos, shot?: Projectile) => boolean;
export type ProjectileKind = 'arrow' | 'shell' | 'wave';
type HitKind = 'melee' | 'sword' | 'scientist-strike' | 'scientist-crush' | 'scientist-rift' | ProjectileKind;
type ProjectileAirView = Readonly<{ from: number; to: number; distance: number }>;
export type Projectile = Pos & Direction & { kind: ProjectileKind; team: Team; targetId: string; damage: number; speed: number; style?: AttackStyle; traveled?: number; launchedAt?: number; flight?: ShellFlight; shellTint?: ShellTint; heroCast?: HeroCast; sourceHeroId?: string; heroWave?: HeroWave; airView?: ProjectileAirView };
export type Impact = Pos & { demonLubuImpact?: true; kind: HitKind; target: Target['kind']; targetId: string; team: Team; damage: number; at: number; numberLane?: number; critical?: boolean; tornado?: boolean; visualLift?: number; style?: AttackStyle; direction?: Direction; groundY?: number; shellTint?: ShellTint; caoUltimate?: true; zhugeUltimate?: true; zhouUltimate?: true; brawlerPunch?: true; groundShatter?: true; skillMark?: 'area' | 'split' | 'graze' | 'jade-big' | 'jade-small' };
export type ShellMiss = ShellLanding & { kind: 'shell'; team: Team; at: number; direction: Direction; shellTint?: ShellTint };
export type Swing = Pos & Direction & { at: number; style: AttackStyle; general: boolean; team: Team };
export type SoldierDeath = Pos & { id: string; at: number; team?: Team; killer?: Team; killerHeroId?: string; coins?: number };
export type BattleResult = 'won' | 'lost' | 'draw';

export type Damage = { demonLubuImpact?: true; target: Target; kind: HitKind; team: Team; amount: number; canHitAir?: boolean; sourceHeroId?: string; style?: AttackStyle; direction?: Direction; landing?: ShellLanding; shellTint?: ShellTint; knockback?: Direction; knockup?: boolean; caoUltimate?: true; zhugeUltimate?: true; zhouUltimate?: true; brawlerPunch?: true; groundShatter?: true; skillMark?: Impact['skillMark'] };
