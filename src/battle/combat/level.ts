import type { Team } from '../catalog.ts';
import { TROOP_HP_MULTIPLIER } from './config.ts';
import type { RecruitPosition } from './config.ts';

export type LevelWave = Readonly<{ at: number; name: string; teams: Readonly<Record<Team, readonly RecruitPosition[]>> }>;
export type LevelPlan = Readonly<{ waves: readonly LevelWave[]; meritNeeded: number; orderFrom: number; orderBy: number }>;

export const FIELD_ORDERS = [
  { id: 'flank', name: '侧翼增援', detail: '在敌军较少的一翼派出 3 名精锐骑兵', color: '#315e76' },
  { id: 'volley', name: '炮火压制', detail: '标记敌军密集处，短暂预警后轰击圈内敌军', color: '#914128' },
  { id: 'shield', name: '前排护盾', detail: '为前排最多 6 名友军减伤 55%，持续 7 秒', color: '#52672d' },
] as const;
export type FieldOrder = typeof FIELD_ORDERS[number]['id'];
export const SIEGE_WINDOW = { chargeFrom: { ally: 790, enemy: 810 }, shotsPerWave: 2, interval: 3.2, damage: 39 } as const;
export const ORDER_VOLLEY = { delay: .6, radius: 115, damage: 35, visualTime: .74 } as const;
export const ORDER_SHIELD = { duration: 7, reduction: .55, targets: 6 } as const;

export const FIRST_LEVEL: LevelPlan = {
  meritNeeded: 3, orderFrom: 15.25, orderBy: 16,
  waves: [
    { at: .65, name: '先锋交锋', teams: {
      ally: [{ x: 248, y: 975, troop: 'guard' }, { x: 310, y: 965, troop: 'lancer' }, { x: 409, y: 966, troop: 'guard' }, { x: 365, y: 1080, troop: 'archer' }],
      enemy: [{ x: 248, y: 628, troop: 'guard' }, { x: 310, y: 635, troop: 'lancer' }, { x: 409, y: 632, troop: 'guard' }],
    } },
    { at: 15, name: '侧翼交战', teams: {
      ally: [{ x: 155, y: 1120, troop: 'cavalry', raidLane: 112 }, { x: 228, y: 1080, troop: 'lancer' }, { x: 310, y: 1090, troop: 'guard' }, { x: 450, y: 1120, troop: 'archer' }],
      enemy: [{ x: 175, y: 485, troop: 'guard' }, { x: 227, y: 487, troop: 'lancer' }, { x: 452, y: 470, troop: 'archer' }, { x: 565, y: 484, troop: 'cavalry', raidLane: 598 }],
    } },
    { at: 32, name: '总攻战车', teams: {
      ally: [
        { x: 142, y: 1050, troop: 'cavalry', raidLane: 110 }, { x: 207, y: 1054, troop: 'cavalry', raidLane: 171 },
        { x: 284, y: 1041, troop: 'guard' }, { x: 419, y: 1035, troop: 'lancer' }, { x: 485, y: 1072, troop: 'archer' },
        { x: 575, y: 1040, troop: 'lancer', maxHp: 35 * TROOP_HP_MULTIPLIER }, { x: 540, y: 1102, troop: 'archer' },
      ],
      enemy: [{ x: 175, y: 481, troop: 'lancer' }, { x: 311, y: 507, troop: 'guard' }, { x: 458, y: 477, troop: 'archer' }],
    } },
  ],
};
