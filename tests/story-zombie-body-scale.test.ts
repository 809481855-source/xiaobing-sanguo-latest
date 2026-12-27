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

test('zombie canonical eye-to-foot sizing is uniform across actions and preserves the foot pivot', () => {
  assert.equal(recruitVisualScale('troop1'), 1);
  assert.equal(recruitVisualScale('troop5'), 1.35);
  assert.equal(recruitVisualScale('troop5', 'researcher'), 1.15);
  assert.equal(recruitVisualScale('troop5', 'technician'), 1.15 * 40 / 42);
  assert.ok(Math.abs(40 * recruitVisualScale('troop1', 'researcher') - 46) < 1e-9);
  assert.ok(Math.abs(42 * recruitVisualScale('troop1', 'technician') - 46) < 1e-9);
  const roster = new BattleRoster({ soldiers: [], carts: { ally: { ...BATTLE_FORMATION.carts.ally, cannon: undefined } } }, () => .5);
  const base = roster.spawnRecruit({ team: 'enemy', troop: 'guard', x: 180, y: 800 }, 0);
  const researcher = roster.spawnRecruit({ team: 'enemy', troop: 'guard', x: 320, y: 800 }, 0);
  const technician = roster.spawnRecruit({ team: 'enemy', troop: 'cavalry', x: 460, y: 800 }, 0);
  researcher.storyZombie = 'researcher'; technician.storyZombie = 'technician';
  const art: Art = { newRecruits: { troop1: image('base') },
    storyZombies: { researcher: image('researcher-attack'), technician: image('technician-attack') },
    storyZombieWalks: { researcher: image('researcher-walk'), technician: image('technician-walk') } };
  const draws = new Map<string, number[]>();
  const context = { drawImage(img: { id: string }, ...args: number[]) { if (img.id) draws.set(img.id, args); },
    createLinearGradient: () => ({ addColorStop() {} }) };
  const ctx = new Proxy(context, { get: (target, key) => key in target ? Reflect.get(target, key) : () => {} }) as unknown as CanvasRenderingContext2D;
  const view = { width: 720, height: 1600, dpr: 1 };
  const state: FieldState = { elapsed: 10, debrisTime: 10, phase: 'running', compactEffects: true,
    combat: { soldiers: roster.soldiers, carts: roster.carts, elapsed: 10, deploying: false, deploymentTime: 0, projectiles: [], impacts: [], shellMisses: [], swings: [], deaths: [] } };
  for (const elite of [false, true]) for (const [aimX, aimY] of directions) for (const phase of ['walk', 'attack'] as const) for (let col = 0; col < 4; col++) {
    for (const unit of [researcher, technician]) Object.assign(unit, { elite, aimX, aimY, targetId: 'test-target',
      mode: phase === 'walk' ? 'chasing' : col === 1 ? 'windup' : 'idle', walkDistance: col * 8,
      swingAt: phase === 'attack' && col === 1 ? 10.01 : undefined,
      strikeUntil: phase === 'attack' && col >= 2 ? 10 + STRIKE_TIME * (col === 2 ? .9 : .2) : 0 });
    draws.clear(); drawField(ctx, art, state, battleLayout(view), view);
    const standard = draws.get('base')!;
    assert.ok(standard);
    for (const [role, unit, expected] of [['researcher', researcher, 1.15], ['technician', technician, 1.15 * 40 / 42]] as const) {
      const rect = draws.get(`${role}-${phase}`)!;
      assert.ok(rect, `${role} ${phase}`);
      const ratio = expected * (elite ? ELITE_RECRUIT.scale : 1);
      assert.ok(Math.abs(rect[6] / standard[6] - ratio) < 1e-9);
      assert.ok(Math.abs(rect[7] / standard[7] - ratio) < 1e-9);
      assert.equal(rect[0], col * 184);
      const scale = TROOP_RENDER_SCALE * ratio;
      assert.ok(Math.abs(rect[4] + 92 * scale - unit.x) < 1e-9);
      assert.ok(Math.abs(rect[5] + 126 * scale - (unit.y + 4)) < 1e-9);
    }
  }
  assert.equal(base.recruitKind, 'troop1');
});
test('manual eye-to-foot measurements stay tied to the reviewed source atlases', async () => {
  const { readFileSync } = await import('node:fs');
  const { createHash } = await import('node:crypto');
  const reviewed = {
    'assets/battle/new-troops/troop1.png': 'ca3b2e9e9be34df454a1a501485f3f7b09d91192310869c0ec4021fb4651a6a9',
    'assets/story/zombie-researcher-attacks.png': '442c2334789698baaa8fb10067d6376d76eef615c95b93424cea27b36877fac8',
    'assets/story/zombie-researcher-walk.png': '6e22424f570422fe3f5be1bd7f34451b24d59278658641cbe117463ca9b35425',
    'assets/story/zombie-technician-attacks.png': '60036d6f5d2844911227ba6e768daeb8a865b614cadc65c7bbe06dce11613f21',
    'assets/story/zombie-technician-walk.png': 'caef201db1ab5e37333f27a8609cfcfc9d810f87a0de76aef2cfba0b9684908a',
  };
  for (const [path, hash] of Object.entries(reviewed)) {
    assert.equal(createHash('sha256').update(readFileSync(path)).digest('hex'), hash,
      `${path} changed; remeasure the body before retaining this calibration`);
  }
});
