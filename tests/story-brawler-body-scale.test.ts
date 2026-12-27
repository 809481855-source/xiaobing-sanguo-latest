import assert from 'node:assert/strict';
import test from 'node:test';
import { BattleRoster } from '../src/battle/combat/roster.ts';
import { STRIKE_TIME, ELITE_RECRUIT } from '../src/battle/combat/config.ts';
import { drawField } from '../src/battle/field.ts';
import { battleLayout } from '../src/battle/layout.ts';
import { recruitVisualScale } from '../src/battle/new-recruits.ts';
import { TROOP_RENDER_SCALE } from '../src/battle/troop-attack-atlas.ts';
import type { Art } from '../src/battle/art.ts';
import type { FieldState } from '../src/battle/combat/presentation.ts';
import { BATTLE_FORMATION } from './fixtures/battle.ts';

const image = (id: string) => ({ id }) as unknown as CanvasImageSource;
const directions = [[0,-1],[1,-1],[1,0],[1,1],[0,1],[-1,1],[-1,0],[-1,-1]];

test('arena minions enlarge uniformly by 10% while other visual scales remain unchanged', () => {
  assert.equal(recruitVisualScale('troop1'), 1);
  assert.equal(recruitVisualScale('troop5'), 1.35);
  assert.equal(recruitVisualScale('troop1', undefined, 'boxer'), 1.1);
  assert.equal(recruitVisualScale('troop5', undefined, 'guard'), 1.1);
  assert.equal(recruitVisualScale('troop1', 'researcher'), 1.15);
  assert.equal(recruitVisualScale('troop1', 'technician'), 1.15 * 40 / 42);
  const roster = new BattleRoster({ soldiers: [], carts: { ally: { ...BATTLE_FORMATION.carts.ally, cannon: undefined } } }, () => .5);
  roster.spawnRecruit({ team: 'enemy', troop: 'guard', x: 180, y: 800 }, 0);
  const boxer = roster.spawnRecruit({ team: 'enemy', troop: 'guard', x: 320, y: 800 }, 0);
  const guard = roster.spawnRecruit({ team: 'enemy', troop: 'cavalry', x: 460, y: 800 }, 0);
  boxer.storyBrawlerMinion = 'boxer'; guard.storyBrawlerMinion = 'guard';
  const art: Art = { newRecruits: { troop1: image('base') },
    storyBrawlerMinions: { boxer: image('boxer-attack'), guard: image('guard-attack') },
    storyBrawlerMinionWalks: { boxer: image('boxer-walk'), guard: image('guard-walk') } };
  const draws = new Map<string, number[]>();
  const context = { drawImage(img: { id: string }, ...args: number[]) { if (img.id) draws.set(img.id, args); },
    createLinearGradient: () => ({ addColorStop() {} }) };
  const ctx = new Proxy(context, { get: (target, key) => key in target ? Reflect.get(target, key) : () => {} }) as unknown as CanvasRenderingContext2D;
  const view = { width: 720, height: 1600, dpr: 1 };
  const state: FieldState = { elapsed: 10, debrisTime: 10, phase: 'running', compactEffects: true,
    combat: { soldiers: roster.soldiers, carts: roster.carts, elapsed: 10, deploying: false, deploymentTime: 0, projectiles: [], impacts: [], shellMisses: [], swings: [], deaths: [] } };
  for (const elite of [false, true]) for (const [aimX, aimY] of directions) for (const phase of ['walk', 'attack'] as const) for (let col = 0; col < 4; col++) {
    for (const unit of [boxer, guard]) Object.assign(unit, { elite, aimX, aimY, targetId: 'test-target',
      mode: phase === 'walk' ? 'chasing' : col === 1 ? 'windup' : 'idle', walkDistance: col * 8,
      swingAt: phase === 'attack' && col === 1 ? 10.01 : undefined,
      strikeUntil: phase === 'attack' && col >= 2 ? 10 + STRIKE_TIME * (col === 2 ? .9 : .2) : 0 });
    draws.clear(); drawField(ctx, art, state, battleLayout(view), view);
    const standard = draws.get('base')!; assert.ok(standard);
    for (const [role, unit] of [['boxer', boxer], ['guard', guard]] as const) {
      const rect = draws.get(`${role}-${phase}`)!; assert.ok(rect, `${role} ${phase}`);
      const ratio = 1.1 * (elite ? ELITE_RECRUIT.scale : 1);
      assert.ok(Math.abs(rect[6] / standard[6] - ratio) < 1e-9);
      assert.ok(Math.abs(rect[7] / standard[7] - ratio) < 1e-9);
      assert.equal(rect[0], col * 184);
      const scale = TROOP_RENDER_SCALE * ratio;
      assert.ok(Math.abs(rect[4] + 92 * scale - unit.x) < 1e-9);
      assert.ok(Math.abs(rect[5] + 126 * scale - (unit.y + 4)) < 1e-9);
    }
  }
});
