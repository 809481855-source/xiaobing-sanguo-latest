import assert from 'node:assert/strict';
import test from 'node:test';
import { drawGuanYuFade, drawGuanYuFlight, drawGuanYuTrail, guanYuNormalVfx } from '../src/battle/guan-yu-normal-fx.ts';
import type { JadeSlashStage } from '../src/battle/combat/normal-skills/guan-yu.ts';

function flakes(travel: number, age: number, stage: JadeSlashStage = 'big', detailed = true) {
  let opacity = 0, x = 0, y = 0;
  const stamps: { x: number; y: number; size: number; alpha: number; row: number; column: number }[] = [];
  const ctx = {
    save() {}, restore() {}, rotate() {},
    set globalAlpha(a: number) { opacity = a; },
    translate(tx: number, ty: number) { x = tx; y = ty; },
    drawImage(_image: CanvasImageSource, sx: number, sy: number, _sw: number, _sh: number, _x: number, _y: number, w: number, h: number) {
      assert.equal(w, h);
      stamps.push({ x, y, size: w, alpha: opacity, row: sy / guanYuNormalVfx.guanYuNormal.cell, column: sx / guanYuNormalVfx.guanYuNormal.cell });
    },
  } as unknown as CanvasRenderingContext2D;
  drawGuanYuTrail(ctx, {} as CanvasImageSource, stage, { x: 100 + travel, y: 280, dirX: 1, dirY: 0 }, travel, 1000, age, 1, detailed);
  return stamps;
}

test('03 Jade flakes stay at fixed world positions and fade without following the blade', () => {
  const old = flakes(172, 0);
  const moved = flakes(198, 0);
  assert.ok(old.length >= 2 && moved.length >= 2);
  const common = old.flatMap(point => moved.filter(stamp => stamp.x === point.x && stamp.y === point.y).map(stamp => [point, stamp] as const));
  assert.ok(common.length >= 2);
  for (const [a, b] of common) {
    assert.equal(b.size, a.size);
    assert.equal(b.column, a.column);
    if (b.x <= 184) assert.ok(b.alpha < a.alpha);
  }
  const after = flakes(172, .032, 'big', false);
  assert.ok(after.length > 0);
  for (const stamp of after) {
    const before = old.find(point => point.x === stamp.x && point.y === stamp.y);
    assert.ok(before);
    assert.equal(stamp.size, before.size);
    assert.equal(stamp.column, before.column);
    if (stamp.x <= 184) assert.ok(before.alpha > stamp.alpha);
  }
  assert.deepEqual(flakes(172, .125), []);
});

test('both stages use small dedicated trail sprites; cost and lifetime remain bounded', () => {
  const large = flakes(500, 0, 'big'); const small = flakes(500, 0, 'small');
  // Low-detail settings do not cause old trail points to jump when only a dissolve cue remains.
  assert.deepEqual(flakes(500, 0, 'big', false), large);
  assert.ok(large.length <= 4 && large.length >= 2);
  assert.equal(small.length, large.length);
  for (const [i, dot] of large.entries()) {
    assert.equal(dot.row, 8, 'never paint a miniature blade shape as trail');
    assert.equal(small[i].row, dot.row);
    assert.ok(small[i].size < dot.size);
  }
  assert.deepEqual(flakes(38, 0), []);
});

test('03 trail uses extra alpha on the existing sprite without growing or lingering', () => {
  const tile = guanYuNormalVfx.guanYuNormal.cell;
  for (const stage of ['big', 'small'] as const) {
    const [fresh] = flakes(62, 0, stage);
    const [lit] = flakes(62, .018, stage);
    const [half] = flakes(62, .06, stage);
    const [end] = flakes(62, .11, stage);
    const initialScale = stage === 'small' ? .17 : .22;
    assert.equal(fresh.size, tile * initialScale);
    assert.equal(half.size, fresh.size);
    assert.equal(half.column, fresh.column);
    assert.equal(end.size, fresh.size);
    assert.equal(fresh.alpha, 0);
    assert.ok(lit.alpha > .8 && lit.alpha < .96);
    assert.ok(half.alpha > .5 && half.alpha < .6);
    assert.ok(end.alpha > 0 && end.alpha < .16);
    assert.deepEqual(flakes(62, .12, stage), []);
  }
});

test('a blade reaching its range limit begins fading at the flight size and brightness', () => {
  const image = {} as CanvasImageSource;
  const pose = { x: 320, y: 650, dirX: 0, dirY: -1 };
  const saved: { opacity: number; rect: number[]; cell: number[] }[] = [];
  let opacity = 0;
  const ctx = {
    save() {}, restore() {}, rotate() {}, translate() {},
    set globalAlpha(a: number) { opacity = a; },
    drawImage(_img: CanvasImageSource, sx: number, sy: number, _sw: number, _sh: number, ...rect: number[]) {
      saved.push({ opacity, rect, cell: [sx, sy] });
    },
  } as unknown as CanvasRenderingContext2D;
  for (const stage of ['big', 'small'] as const) for (const distance of [0, 80, 200]) {
    drawGuanYuFlight(ctx, image, stage, pose, distance, 1000, 1, false);
    const flying = saved.at(-1)!; saved.length = 0; // Ignore independent trail motes.
    for (const q of [0, .25, .75, 1]) drawGuanYuFade(ctx, image, stage, pose, q, distance, 1000);
    const [start, early, late, end] = saved.splice(0);
    assert.equal(start.opacity, flying.opacity);
    assert.ok(start.opacity > early.opacity && early.opacity > late.opacity && late.opacity > end.opacity);
    assert.equal(end.opacity, 0);
    for (const frame of [start, early, late, end]) {
      assert.deepEqual(frame.rect, flying.rect);
      assert.deepEqual(frame.cell, start.cell);
    }
  }
});
