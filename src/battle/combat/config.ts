import type { Team, Troop } from '../catalog.ts';

export const TROOP_NAMES: Record<Troop, string> = { cavalry: '骑兵', archer: '弓兵', lancer: '枪兵', guard: '步兵' };

type Weapon = { kind: 'melee' } | { kind: 'arrow'; speed: number };
export type TroopStats = {
  maxHp: number;
  radius: number;
  moveSpeed: number;
  reach: number;
  windup: number;
  cooldown: number;
  damage: number;
  weapon: Weapon;
};

export const TROOP_HP_MULTIPLIER = 6;
export const ELITE_RECRUIT = { minHp: 1100, scale: 1.3 } as const;
export const BATTLE_TIME_LIMIT = 3 * 60;

// Distance is in original art coordinates; moveSpeed is units per second, reach is measured between body edges.
export const TROOP_STATS: Readonly<Record<Troop, Readonly<TroopStats>>> = {
  cavalry: { maxHp: 84 * TROOP_HP_MULTIPLIER, radius: 28, moveSpeed: 74, reach: 18, windup: .20, cooldown: .72, damage: 19, weapon: { kind: 'melee' } },
  archer: { maxHp: 55 * TROOP_HP_MULTIPLIER, radius: 23, moveSpeed: 46.5, reach: 222, windup: .28, cooldown: .96, damage: 15, weapon: { kind: 'arrow', speed: 580 } },
  lancer: { maxHp: 74 * TROOP_HP_MULTIPLIER, radius: 24, moveSpeed: 54.5, reach: 42, windup: .26, cooldown: .81, damage: 17, weapon: { kind: 'melee' } },
  guard: { maxHp: 108 * TROOP_HP_MULTIPLIER, radius: 25, moveSpeed: 43, reach: 16, windup: .22, cooldown: .78, damage: 13, weapon: { kind: 'melee' } },
};

// The same troop roles have lighter bodies and lower damage in mass reinforcements.
export const RECRUIT_STATS: Readonly<Record<Troop, Readonly<TroopStats>>> = {
  cavalry: { maxHp: 32 * TROOP_HP_MULTIPLIER, radius: 13, moveSpeed: 55, reach: 15, windup: .21, cooldown: .9, damage: 7, weapon: { kind: 'melee' } },
  archer: { maxHp: 21 * TROOP_HP_MULTIPLIER, radius: 10, moveSpeed: 27.5, reach: 160, windup: .28, cooldown: 1.13, damage: 5, weapon: { kind: 'arrow', speed: 580 } },
  lancer: { maxHp: 29 * TROOP_HP_MULTIPLIER, radius: 12, moveSpeed: 27.5, reach: 31, windup: .26, cooldown: .9, damage: 6, weapon: { kind: 'melee' } },
  guard: { maxHp: 39 * TROOP_HP_MULTIPLIER, radius: 12, moveSpeed: 27.5, reach: 14, windup: .22, cooldown: .88, damage: 5, weapon: { kind: 'melee' } },
};

export type RecruitPosition = Readonly<{ x: number; y?: number; troop: Troop; raidLane?: number; maxHp?: number; airborne?: boolean }>;
// The two entrance corridors stay outside the cart bodies until their merge line.
export const RECRUIT_ENTRY = {
  left: { x: 68, width: 56 }, right: { x: 596, width: 56 },
  offscreen: 58, spawnDepth: 48, rangedDelay: 175, rearGap: 64,
  enemy: { mergeY: 420, frontY: 537, rearY: 463 },
  ally: { mergeY: 1205, frontY: 1083, rearY: 1157 },
} as const;
type LordSkill = Readonly<{ firstAt: number; cooldown: number }> & (
  { kind: 'heal'; amount: number; targets: number } | { kind: 'reinforce'; wave: readonly RecruitPosition[] }
);
export type CommanderStats = Readonly<{
  firstWaveAt: number;
  waveInterval: number;
  maxAlive: number;
  wave: readonly RecruitPosition[];
  lordLevel?: number;
  // Only the unused scripted prototype has its previous one-off commander power.
  skill?: LordSkill;
}>;
export const LORD_SKILLS = {
  heal: { cooldown: 15, fraction: .15 },
  recruit: { cooldown: 5 },
  cannon: { cooldown: 5, shotGap: .30, followThrough: .85, extraReach: 160 },
} as const;
export const ARRIVAL_TIME = .36;
export const HERO_ARRIVAL_POSE_TIME = .10;
export const COIN_FLIGHT_TIME = .8;
export const COIN_BOUNCE_END = 1.4;
export const COIN_SETTLE_TIME = .35;
export const COIN_HOLD_TIME = 1;
export const COIN_FADE_START = COIN_BOUNCE_END + COIN_SETTLE_TIME + COIN_HOLD_TIME;
export const COIN_FADE_TIME = .35;
export const COIN_TIME = COIN_FADE_START + COIN_FADE_TIME;

export type ShellTint = 'ember' | 'green' | 'blue';
export type Muzzle = Readonly<{ x: number; y: number; shellTint?: ShellTint }>;
export type CannonStats = Readonly<{
  reach: number;
  windup: number;
  cooldown: number;
  damage: number;
  speed: number;
  lofted?: boolean;
  muzzles: readonly [Muzzle, ...Muzzle[]];
}>;

// World positions aligned to the painted cannon openings in the 720 × 1600 PSD.
export const CART_CANNONS: Readonly<Record<Team, CannonStats>> = {
  ally: { reach: 445, windup: .34, cooldown: 1.58, damage: 23, speed: 930, muzzles: [{ x: 314, y: 1345 }, { x: 402, y: 1345 }] },
  // The right muzzle is the blue hub in the enemy cart's gear sprite.
  enemy: { reach: 425, windup: .37, cooldown: 1.71, damage: 19, speed: 840, muzzles: [{ x: 230, y: 213, shellTint: 'green' }, { x: 476, y: 213, shellTint: 'blue' }] },
};

// The same allied cart starts every mode.
export const ALLY_CART_BASE = { x: 359, y: 1276, radius: 77, maxHp: 800, cannon: CART_CANNONS.ally } as const;

// Visual-only idle motion shared by versus and challenge. Distances are in design pixels.
export const CART_BOUNCE = {
  bodyAmplitude: 2,        // peak distance from the resting Y
  bodyAngularSpeed: 12,      // radians per second
  partAmplitude: .5,         // extra motion on loose parts
  partAngularSpeed: 17,      // radians per second
  decorativeWheelRatio: .5,  // fraction of the body motion
} as const;

export const CART_DEBRIS_TIME = .68;
export const MUZZLE_FLASH_TIME = .23;
export const MUZZLE_SMOKE_TIME = .42;
export const COMBAT_STEP = 1 / 60;
export const HERO_ATTACK_RATE = 3;
export const HERO_RANGE_MULTIPLIER = 1.5;
export const HERO_SHORT_BARRAGE_SPEED = 470;

// Quantize the full cycle only once. Rounding windup and cooldown separately would
// compound their delays on the 60 Hz simulation and slow down consecutive barrages.
const heroStats = (troop: Troop): Readonly<TroopStats> => {
  const base = TROOP_STATS[troop];
  const baseTicks = Math.ceil(base.windup / COMBAT_STEP) + Math.ceil(base.cooldown / COMBAT_STEP);
  const cycle = Math.round(baseTicks / HERO_ATTACK_RATE);
  const windup = Math.max(1, Math.round(base.windup / COMBAT_STEP / HERO_ATTACK_RATE));
  return { ...base, windup: windup * COMBAT_STEP, cooldown: (cycle - windup) * COMBAT_STEP };
};
export const HERO_STATS: Readonly<Record<Troop, Readonly<TroopStats>>> = {
  guard: heroStats('guard'), cavalry: heroStats('cavalry'), archer: heroStats('archer'), lancer: heroStats('lancer'),
};
export const HIT_TIME = .52;
export const DAMAGE_NUMBER_TIMING = { enter: .14, hold: .5, fade: .1 } as const;
export const DAMAGE_NUMBER_TIME = DAMAGE_NUMBER_TIMING.enter + DAMAGE_NUMBER_TIMING.hold + DAMAGE_NUMBER_TIMING.fade;
export const TROOP_HEALTH_BAR_TIME = 1;
export const HP_LOSS_HOLD = .16;
export const HP_LOSS_DRAIN = .34;
export const CAVALRY_CHARGE = {
  extraReach: 60, speed: 390, maxTime: .34, contactGap: 5,
  cooldown: 3, recovery: .24, damageMultiplier: 1.65,
  knockbackTime: .32, knockbackDistance: 84,
} as const;
export const TORNADO_REACTION = { duration: .55, distance: 185, lift: 110 } as const;
export const SHELL_IMPACT_TIME = .74;
export const FALL_TIME = .37;
export const TROOP_FALL_TIME = .64;
export const STRIKE_TIME = .18;
export const ARENA = { left: 43, right: 677, top: 409, bottom: 1230 };
