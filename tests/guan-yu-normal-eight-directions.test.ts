import assert from 'node:assert/strict';
import test from 'node:test';
import { drawGuanYuContact, drawGuanYuFade, drawGuanYuFlight, drawGuanYuRelease, guanYuNormalVfx } from '../src/battle/guan-yu-normal-fx.ts';

const { guanYuNormal: atlas } = guanYuNormalVfx;
const facings = [
  ['east', 0, 1, 0], ['southeast', 45, 1, 1], ['south', 90, 0, 1], ['southwest', 135, -1, 1],
  ['west', 180, -1, 0], ['northwest', -135, -1, -1], ['north', -90, 0, -1], ['northeast', -45, 1, -1],
] as const;

for (const [facing, angle, dx, dy] of facings) test(`Guan Yu uses both original slash strips without distortion when facing ${facing}`, () => {
  const image = {} as CanvasImageSource;
  const pose = { x: 360, y: 620, dirX: dx / Math.hypot(dx, dy), dirY: dy / Math.hypot(dx, dy) };
  const angles: number[] = [], pivots: number[][] = [], draws: number[][] = [];
  const ctx = {
    save() {}, restore() {}, translate(x: number, y: number) { pivots.push([x, y]); },
    rotate(radians: number) { angles.push(radians); },
    drawImage(src: CanvasImageSource, ...args: number[]) { assert.equal(src, image); draws.push(args); },
  } as unknown as CanvasRenderingContext2D;
  for (const stage of ['big', 'small'] as const) {
    const suffix = stage === 'big' ? 'Big' : 'Small';
    for (const i of [0, 1, 2, 3]) {
      const p = (i + .5) / 4;
      drawGuanYuRelease(ctx, image, stage, pose, p);
      drawGuanYuFlight(ctx, image, stage, pose, p * .20 * 200, 200, 1, false);
      drawGuanYuContact(ctx, image, stage, pose, pose, [.025, .075, .13, .17][i], true);
      drawGuanYuFade(ctx, image, stage, pose, p);
      const keys = [`muzzle${suffix}`, stage, `hit${suffix}`, `fade${suffix}`] as const;
      const anchors = [atlas.muzzlePivot, atlas.pivot, atlas.hitPivot, atlas.pivot];
      const reinforced = i < 2;
      assert.equal(draws.length, reinforced ? 5 : 4);
      const core = reinforced ? 3 : 2;
      if (reinforced) {
        assert.deepEqual(draws[2].slice(0, 4), draws[3].slice(0, 4), 'use the same authored cel for the crossing glint');
        assert.ok(Math.abs(angles[2] - angles[3] - Math.PI / 3) < 1e-8);
        const [, , , , x, y, w, h] = draws[2];
        assert.equal(w, h);
        assert.ok(Math.abs(x + atlas.hitPivot[0] * w / atlas.cell) < 1e-8);
        assert.ok(Math.abs(y + atlas.hitPivot[1] * h / atlas.cell) < 1e-8);
      }
      const primary = [draws[0], draws[1], draws[core], draws.at(-1)!];
      const mainAngles = [angles[0], angles[1], angles[core], angles.at(-1)!];
      assert.deepEqual(pivots, Array.from({ length: draws.length }, () => [pose.x, pose.y]));
      assert.equal(angles.length, draws.length);
      for (let j = 0; j < mainAngles.length; j++) {
        const sourceHeading = j === 0 || j === 2 ? atlas.accentBasisDegrees : atlas.basisDegrees;
        assert.ok(Math.abs(mainAngles[j] - (angle - sourceHeading) * Math.PI / 180) < 1e-8);
        const cell = atlas.phases[keys[j]][j === 3 ? 0 : i];
        const [sx, sy, sw, sh, x, y, w, h] = primary[j];
        assert.deepEqual([sx, sy, sw, sh], [cell % atlas.columns * atlas.cell, Math.floor(cell / atlas.columns) * atlas.cell, atlas.cell, atlas.cell]);
        assert.ok(w > 0 && h === w);
        assert.ok(Math.abs(x + anchors[j][0] * w / atlas.cell) < 1e-8);
        assert.ok(Math.abs(y + anchors[j][1] * h / atlas.cell) < 1e-8);
      }
      angles.length = 0; pivots.length = 0; draws.length = 0;
    }
  }
});


