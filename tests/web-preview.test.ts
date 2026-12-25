import assert from 'node:assert/strict';
import test from 'node:test';
import { previewControlStyle, previewDpr } from '../src/platform/web-preview.ts';
import { PREVIEW_SIZE, PREVIEW_VIEW, previewSize } from '../src/platform/web-preview.ts';

test('web preview fits the whole portrait game and scales by the limiting dimension', () => {
  assert.deepEqual(PREVIEW_SIZE, { width: 720, height: 1600 });
  assert.deepEqual(PREVIEW_VIEW, { width: 360, height: 800 });
  assert.deepEqual(previewSize(720, 1600), { width: 720, height: 1600, scale: 1, sceneScale: 2 });
  assert.deepEqual(previewSize(1280, 800), { width: 360, height: 800, scale: .5, sceneScale: 1 });
  assert.deepEqual(previewSize(360, 1600), { width: 360, height: 800, scale: .5, sceneScale: 1 });
  assert.deepEqual(previewSize(1200, 2400), { width: 1080, height: 2400, scale: 1.5, sceneScale: 3 });
  assert.equal(previewSize(0, 0).sceneScale, 0);
});


test('touch screens keep retina resolution without the cost of a 3x backing canvas', () => {
  assert.equal(previewDpr(3, .8, true), 1.6);
  assert.equal(previewDpr(2, 1, true), 2);
  assert.equal(previewDpr(3, 1, false), 3);
});



test('CSS percentages preserve hit boxes at mobile sizes without a full-scene transform', () => {
  const rect = { x: 30, y: 130, w: 80, h: 40 };
  const box = previewControlStyle(rect);
  const screen = previewSize(390, 690);
  for (const [key, value, size] of [['left', rect.x, screen.width], ['top', rect.y, screen.height],
    ['width', rect.w, screen.width], ['height', rect.h, screen.height]] as const) {
    assert.ok(Math.abs(parseFloat(box[key]) * size / 100 - value * screen.sceneScale) < 1e-9);
  }
});

test('pause target expands to at least 44 CSS pixels and clamps within the preview frame', async () => {
  const { previewPauseControlStyle } = await import('../src/platform/web-preview.ts');
  const style = previewPauseControlStyle({ x: 6, y: 6, w: 48, h: 48 });
  assert.match(style.width, /44px/);
  assert.match(style.height, /44px/);
  assert.match(style.left, /^clamp\(min\(6px, 50%\),/);
  assert.match(style.top, /^clamp\(min\(6px, 50%\),/);
  assert.match(style.width, /calc\(100% - 12px\)/);
});
