import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import type { Art } from '../src/battle/art.ts';
import { LORD_ATTACK_ATLAS, LORD_ATTACK_CELL, LORD_FRAME, LORD_SCALE_BASE, LORDS, SPRITES } from '../src/battle/catalog.ts';
import { CART_CANNONS } from '../src/battle/combat/config.ts';
import type { Cannon } from '../src/battle/combat/model.ts';
import { drawField } from '../src/battle/field.ts';
import { battleLayout } from '../src/battle/layout.ts';
import { lordAttackFrame } from '../src/battle/lord-pose.ts';
import { BattleState } from '../src/battle/state.ts';
import { BATTLE_IMAGES } from '../src/resources.ts';
import { BATTLE_FORMATION } from './fixtures/battle.ts';

const anchor = { x: 500, y: 600 };
const sectors = [[0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]] as const;

test('all eight Lord facings select four distinct cels using aim and the real shot snapshot', () => {
  for (const stats of Object.values(CART_CANNONS)) {
    for (const [row, [dx, dy]] of sectors.entries()) {
      const target = { x: anchor.x + dx * 80, y: anchor.y + dy * 80 };
      const aim: Cannon = { stats, readyAt: 0, muzzleIndex: 0, aim: { targetId: 'live', fireAt: 1 } };
      const released: Cannon = { ...aim, aim: undefined, flash: { ...anchor, dirX: dx, dirY: dy, at: 1 }, shotTarget: target };
      const moved = { x: anchor.x - dx * 40, y: anchor.y - dy * 40 };
      assert.deepEqual(lordAttackFrame(anchor, 'running', aim, target, .67), { row, column: 0 });
      assert.deepEqual(lordAttackFrame(anchor, 'running', aim, target, .95), { row, column: 1 });
      assert.deepEqual(lordAttackFrame(anchor, 'running', released, moved, 1), { row, column: 2 });
      assert.deepEqual(lordAttackFrame(anchor, 'paused', released, moved, 1.3), { row, column: 3 });
      assert.deepEqual(lordAttackFrame(anchor, 'tactics', released, moved, 1.3), { row, column: 3 });
      assert.equal(lordAttackFrame(anchor, 'running', released, moved, 1.61), undefined);
      assert.equal(lordAttackFrame(anchor, 'running', aim, undefined, .95), undefined);
      assert.equal(lordAttackFrame(anchor, 'won', released, moved, 1.3), undefined);
    }
  }
});

test('existing Lord draws selected atlas cel at the same foot and world scale as its portrait', () => {
  const path = `assets/battle/${SPRITES[LORD_ATTACK_ATLAS].file}`;
  assert.equal(new Map(BATTLE_IMAGES).get(LORD_ATTACK_ATLAS), path);
  const png = readFileSync(new URL(`../${path}`, import.meta.url));
  const { w, h } = LORD_ATTACK_CELL;
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20), png[25]], [4 * w, 8 * h, 6]);
  const state = new BattleState(BATTLE_FORMATION);
  state.action('start');
  const lord = LORDS.ally;
  const cannon = state.combat.carts.ally.cannon!;
  const t = state.elapsed;
  cannon.flash = { x: lord.x, y: lord.y, dirX: 1, dirY: 0, at: t };
  cannon.shotTarget = { x: lord.x + 100, y: lord.y };
  const captures: number[][] = [];
  const atlas = {} as CanvasImageSource;
  const ctx = new Proxy({
    drawImage(image: CanvasImageSource, ...coords: number[]) { if (image === atlas) captures.push(coords); },
    createLinearGradient() { return { addColorStop() {} }; },
  }, { get: (target, key) => key in target ? Reflect.get(target, key) : () => {} }) as unknown as CanvasRenderingContext2D;
  const view = { width: 720, height: 1600, dpr: 1 };
  const art: Art = { [LORD_ATTACK_ATLAS]: atlas };
  const scale = lord.height / LORD_SCALE_BASE;
  const dest = [-LORD_FRAME.footX * scale, -LORD_FRAME.footY * scale, LORD_FRAME.w * scale, LORD_FRAME.h * scale];
  drawField(ctx, art, state, battleLayout(view), view);
  assert.deepEqual(captures.splice(0), [[2 * w, 2 * h, w, h, ...dest]]);
  state.action('pause');
  state.advance(.25);
  drawField(ctx, art, state, battleLayout(view), view);
  assert.deepEqual(captures, [[2 * w, 2 * h, w, h, ...dest]]);
});
