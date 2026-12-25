import assert from 'node:assert/strict';
import test from 'node:test';
import { BattleRoster } from '../src/battle/combat/roster.ts';
import { drawField } from '../src/battle/field.ts';
import { battleLayout } from '../src/battle/layout.ts';
import { NEW_RECRUITS, WALK_BY_DIRECTION, recruitVisualScale } from '../src/battle/new-recruits.ts';
import { TROOP_RENDER_SCALE } from '../src/battle/troop-attack-atlas.ts';
import { STRIKE_TIME } from '../src/battle/combat/config.ts';
import type { Art } from '../src/battle/art.ts';
import type { FieldState } from '../src/battle/combat/presentation.ts';
import { BATTLE_FORMATION } from './fixtures/battle.ts';

const image = (id: string) => ({ id }) as unknown as CanvasImageSource;
const vectors = [[0,-1],[1,-1],[1,0],[1,1],[0,1],[-1,1],[-1,0],[-1,-1]];

test('mounted rider is enlarged uniformly in both teams, all directions and action frames, without shifting hoof pivot', () => {
  assert.equal(recruitVisualScale('troop4'), 1);
  assert.equal(recruitVisualScale('troop5'), 1.35);
  for (const team of ['ally', 'enemy'] as const) {
    const roster = new BattleRoster({ soldiers: [], carts: { ally: { ...BATTLE_FORMATION.carts.ally, cannon: undefined } } }, () => .5);
    roster.spawnRecruit({ team, troop: 'archer', x: 250, y: 800 }, 0);
    const bow = roster.spawnRecruit({ team, troop: 'archer', x: 320, y: 800 }, 0);
    const rider = roster.spawnRecruit({ team, troop: 'cavalry', x: 450, y: 800 }, 0);
    roster.soldiers.splice(0, 1); // remove airborne lantern from rendering
    const walk = image('walk'), standing = image('rider'), crossbow = image('crossbow');
    const walks = Object.fromEntries(Object.values(WALK_BY_DIRECTION.troop5!).map(key => [key, walk]));
    const art: Art = { newRecruits: { troop4: crossbow, troop5: standing }, newRecruitWalks: walks };
    const draws = new Map<string, number[]>();
    const context = { drawImage(img: { id: string }, ...r: number[]) { if (img.id) draws.set(img.id, r); },
      createLinearGradient: () => ({ addColorStop() {} }) };
    const ctx = new Proxy(context, { get: (target, key) => key in target ? Reflect.get(target, key) : () => {} }) as unknown as CanvasRenderingContext2D;
    const view = { width: 720, height: 1600, dpr: 1 };
    const state: FieldState = { elapsed: 10, debrisTime: 10, phase: 'running', compactEffects: true,
      combat: { soldiers: roster.soldiers, carts: roster.carts, elapsed: 10, deploying: false, deploymentTime: 0, projectiles: [], impacts: [], shellMisses: [], swings: [], deaths: [] } };
    for (const [aimX,aimY] of vectors) for (const phase of ['walking', 'attack'] as const) for (let col=0; col<4; col++) {
      Object.assign(rider, { aimX, aimY, targetId: 'test-target', mode: phase === 'walking' ? 'chasing' : col === 1 ? 'windup' : 'idle',
        walkDistance: col * 8, swingAt: phase === 'attack' && col === 1 ? 10.01 : undefined,
        strikeUntil: phase === 'attack' && col >= 2 ? 10 + STRIKE_TIME * (col === 2 ? .9 : .2) : 0 });
      draws.clear(); drawField(ctx, art, state, battleLayout(view), view);
      const r = draws.get(phase === 'walking' ? 'walk' : 'rider')!;
      const b = draws.get('crossbow')!;
      assert.ok(r && b);
      assert.equal(r[0], col * 184, `${phase} frame ${col}`);
      assert.ok(Math.abs(r[6] / b[6] - 1.35) < 1e-9);
      assert.ok(Math.abs(r[7] / b[7] - 1.35) < 1e-9);
      const scale = TROOP_RENDER_SCALE * recruitVisualScale('troop5');
      assert.ok(Math.abs(r[4] + NEW_RECRUITS.troop5.foot[0] * scale - rider.x) < 1e-9);
      assert.ok(Math.abs(r[5] + NEW_RECRUITS.troop5.foot[1] * scale - (rider.y + 4)) < 1e-9);
      assert.equal(bow.recruitKind, 'troop4');
    }
  }
});
