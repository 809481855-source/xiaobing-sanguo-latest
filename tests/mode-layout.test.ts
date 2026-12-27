import assert from 'node:assert/strict';
import test from 'node:test';
import { modeMenuLayout } from '../src/app/modes.ts';
import { MODE_ROAD_CLEAR_Y, modeSceneFrame } from '../src/app/mode-stage.ts';
import type { Rect, Viewport } from '../src/battle/layout.ts';
import { modeArtworkFrame } from '../src/battle/login.ts';

const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
const actions = ['mode-versus', 'mode-challenge', 'mode-story', 'mode-heroes'];

test('menu docks all four hit targets at the bottom without covering the machine or chase', () => {
  const views: Viewport[] = [
    { width: 360, height: 800, dpr: 1 },
    { width: 720, height: 1600, dpr: 1, insets: { top: 0, right: 0, bottom: 0, left: 0 } },
    { width: 390, height: 844, dpr: 2, insets: { top: 24, bottom: 21, left: 0, right: 0 }, capsule: { x: 276, y: 30, w: 100, h: 31 } },
    { width: 320, height: 568, dpr: 1, insets: { top: 20, bottom: 15, left: 3, right: 3 }, capsule: { x: 228, y: 24, w: 80, h: 30 } },
    { width: 844, height: 390, dpr: 1, insets: { top: 0, bottom: 6, left: 44, right: 44 } },
  ];
  for (const view of views) {
    const art = modeSceneFrame(view), { controls, statusY } = modeMenuLayout(view);
    const canvasRect = (x: number, y: number, w: number, h: number) => ({
      x: art.x + x * art.scale, y: art.y + y * art.scale, w: w * art.scale, h: h * art.scale,
    });
    const protectedRects = [canvasRect(220, 570, 530, 530), canvasRect(0, 1100, 900, MODE_ROAD_CLEAR_Y - 1100), canvasRect(421, 488, 380, 180)];
    assert.deepEqual(controls.map(ctl => ctl.action), actions);
    const deckStart = Math.min(...controls.map(({ rect }) => rect.y));
    const deckEnd = Math.max(...controls.map(({ rect }) => rect.y + rect.h));
    assert.ok(Math.abs(deckEnd - (view.height - (view.insets?.bottom ?? 0) - 10)) < 1e-6);
    assert.ok(deckStart > view.height / 2);
    assert.ok(statusY - 6 >= art.y + MODE_ROAD_CLEAR_Y * art.scale, 'status stays clear of the road too');
    if (view.width < view.height) {
      assert.equal(controls[0].rect.y, controls[1].rect.y);
      assert.equal(controls[2].rect.y, controls[3].rect.y);
      assert.ok(controls[0].rect.y < controls[2].rect.y);
    }
    controls.forEach(({ rect }, n) => {
      assert.ok(rect.w >= 44 && rect.w <= 194 && rect.h >= 44 && rect.h <= 52);
      assert.ok(rect.x >= (view.insets?.left ?? 0) && rect.x + rect.w <= view.width - (view.insets?.right ?? 0));
      assert.ok(rect.y >= (view.insets?.top ?? 0) && rect.y + rect.h <= view.height - (view.insets?.bottom ?? 0));
      assert.ok(!view.capsule || !overlaps(rect, view.capsule));
      assert.ok(protectedRects.every(area => !overlaps(rect, area)), JSON.stringify(view));
      assert.ok(controls.slice(0, n).every(other => !overlaps(rect, other.rect)));
    });
  }
});


test('only tight viewports need the artwork to pan upward for the bottom dock', () => {
  const portrait = { width: 360, height: 800, dpr: 1 };
  assert.deepEqual(modeSceneFrame(portrait), modeArtworkFrame(portrait));
  const compact = { width: 320, height: 568, dpr: 1, insets: { top: 20, bottom: 15, left: 0, right: 0 } };
  const original = modeArtworkFrame(compact), adjusted = modeSceneFrame(compact);
  assert.ok(adjusted.y < original.y);
  assert.equal(adjusted.scale, original.scale);
  assert.equal(adjusted.x, original.x);
});
