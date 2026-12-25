import assert from 'node:assert/strict';
import test from 'node:test';
import { drawModeBackground, LOGIN_IMAGE_SIZE } from '../src/battle/login.ts';

test('mode background uses undistorted artwork, centers the 720-wide stage and clamps bleed', () => {
  const draws: number[][] = [];
  const text: string[] = [];
  const ctx = new Proxy({}, { get: (_, key) => {
    if (key === 'drawImage') return (_: unknown, ...args: number[]) => draws.push(args);
    if (key === 'fillText' || key === 'strokeText') return (value: string) => text.push(value);
    return () => undefined;
  }, set: () => true }) as CanvasRenderingContext2D;
  const image = {} as CanvasImageSource;
  const view = { width: 720, height: 1600, dpr: 1 };
  drawModeBackground(ctx, view, image);
  drawModeBackground(ctx, view, image, 100);
  drawModeBackground(ctx, view, image, -100);
  assert.deepEqual(LOGIN_IMAGE_SIZE, { width: 900, height: 1600 });
  assert.deepEqual(draws, [[-90, 0, 900, 1600], [0, 0, 900, 1600], [-180, 0, 900, 1600]]);
  assert.deepEqual(text, []);
});
