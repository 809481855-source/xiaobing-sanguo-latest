import assert from 'node:assert/strict';
import test from 'node:test';
import type { Soldier, CombatSetup } from '../src/battle/combat/model.ts';
import type { FieldState } from '../src/battle/combat/presentation.ts';
import type { Art } from '../src/battle/art.ts';
import { BattleRoster } from '../src/battle/combat/roster.ts';
import { airbornePose } from '../src/battle/airborne-presentation.ts';
import { drawTroopShadow, drawTroopTeamMarker, TROOP_SHADOW } from '../src/battle/troop-shadow.ts';
import { drawTroopHealth } from '../src/battle/battle-ui.ts';
import { drawField } from '../src/battle/field.ts';
import { battleLayout } from '../src/battle/layout.ts';
import { BATTLE_FORMATION } from './fixtures/battle.ts';

const soldier = (team: 'ally' | 'enemy', extra: object = {}) =>
  ({ x: 120, y: 350, hp: 20, maxHp: 40, team, ...extra }) as Soldier;

test('team ellipses retain shadow geometry and use translucent solid blue and red markers', () => {
  for (const team of ['ally', 'enemy'] as const) {
    const shapes: { x: number; y: number; rx: number; ry: number; color: string; alpha: number }[] = [];
    const dashes: number[][] = [];
    const raw = { fillStyle: '', strokeStyle: '', globalAlpha: 1,
      ellipse(x: number, y: number, rx: number, ry: number) {
        shapes.push({ x, y, rx, ry, color: String(this.fillStyle), alpha: this.globalAlpha });
      },
      setLineDash(d: number[]) { dashes.push([...d]); },
    };
    const ctx = new Proxy(raw, { get: (obj, key) => key in obj ? Reflect.get(obj, key) : () => {} }) as unknown as CanvasRenderingContext2D;
    const unit = soldier(team);
    drawTroopShadow(ctx, unit, 350, 1);
    drawTroopTeamMarker(ctx, unit, unit.x, 350);
    assert.equal(shapes.length, 2);
    assert.deepEqual(shapes[0] && [shapes[0].x, shapes[0].y, shapes[0].rx, shapes[0].ry],
      [shapes[1].x, shapes[1].y, shapes[1].rx, shapes[1].ry]);
    assert.deepEqual([shapes[1].rx, shapes[1].ry], [TROOP_SHADOW.radiusX, TROOP_SHADOW.radiusY]);
    assert.ok(shapes[1].alpha > 0 && shapes[1].alpha < 1);
    assert.equal(shapes[1].color, team === 'ally' ? 'rgba(39, 125, 235, .26)' : 'rgba(218, 53, 53, .26)');
    assert.equal(dashes.some(d => d.length > 0), false);
    const count = shapes.length;
    drawTroopTeamMarker(ctx, soldier(team, { hp: 0 }), 120, 350);
    assert.equal(shapes.length, count);
  }
});

test('airborne marker follows the flying body while its shadow remains on the ground', () => {
  const setup: CombatSetup = { soldiers: [], carts: { ally: { ...BATTLE_FORMATION.carts.ally, cannon: undefined } } };
  const roster = new BattleRoster(setup, () => .5);
  const lantern = roster.spawnRecruit({ team: 'ally', troop: 'archer', x: 360, y: 790 }, 0);
  const circles: { x: number; y: number; rx: number; ry: number; color: string }[] = [];
  const raw = { fillStyle: '', ellipse(x: number, y: number, rx: number, ry: number) {
    circles.push({ x, y, rx, ry, color: String(this.fillStyle) });
  }, createLinearGradient: () => ({ addColorStop() {} }) };
  const ctx = new Proxy(raw, { get: (obj, key) => key in obj ? Reflect.get(obj, key) : () => {} }) as unknown as CanvasRenderingContext2D;
  const art = { newRecruits: { troop2: {} } } as unknown as Art;
  const time = 1, view = { width: 720, height: 1600, dpr: 1 };
  const state: FieldState = { elapsed: time, debrisTime: time, phase: 'running', compactEffects: true,
    combat: { soldiers: roster.soldiers, carts: roster.carts, elapsed: time, deploying: false, deploymentTime: 0,
      projectiles: [], impacts: [], shellMisses: [], swings: [], deaths: [] } };
  drawField(ctx, art, state, battleLayout(view), view);
  const marker = circles.find(c => c.color === 'rgba(39, 125, 235, .26)');
  const shadow = circles.find(c => c.color === '#392b23');
  const pose = airbornePose(lantern, time)!;
  assert.ok(marker && shadow);
  assert.equal(marker.x, lantern.x + pose.sway);
  assert.equal(marker.y, lantern.y - pose.lift + TROOP_SHADOW.offsetY);
  assert.equal(shadow.y, lantern.y + TROOP_SHADOW.offsetY);
  assert.deepEqual([marker.rx, marker.ry], [shadow.rx, shadow.ry]);
});

test('existing transient troop health bars receive team-colored borders without changing life fills', () => {
  for (const team of ['ally', 'enemy'] as const) {
    const borders: { color: string; args: number[] }[] = [];
    const raw = { strokeStyle: '', strokeRect(...args: number[]) { borders.push({ color: String(this.strokeStyle), args }); } };
    const ctx = new Proxy(raw, { get: (obj, key) => key in obj ? Reflect.get(obj, key) : () => {} }) as unknown as CanvasRenderingContext2D;
    drawTroopHealth(ctx, {} as Art, soldier(team), 120, 300, 1);
    assert.equal(borders.length, 1);
    assert.equal(borders[0].color, team === 'ally' ? '#358fe9' : '#e34242');
    assert.deepEqual(borders[0].args, [97, 300, 46, 12]);
  }
});
