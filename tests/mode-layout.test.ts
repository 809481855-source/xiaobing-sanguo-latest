import assert from 'node:assert/strict';
import test from 'node:test';
import { modeLayout } from '../src/app/modes.ts';

test('mode buttons stay compact, bottom-aligned, and inside mobile safe areas', () => {
  for (const [width, height, insets] of [
    [390, 844, { top: 47, right: 0, bottom: 34, left: 0 }],
    [320, 568, { top: 20, right: 0, bottom: 16, left: 0 }],
    [720, 1600, { top: 0, right: 0, bottom: 0, left: 0 }],
  ] as const) {
    const buttons = modeLayout({ width, height, dpr: 1, insets });
    assert.equal(buttons.length, 4);
    for (const [i, { rect }] of buttons.entries()) {
      assert.ok(rect.w <= 280 && rect.h >= 48 && rect.h <= 64);
      assert.ok(rect.x >= insets.left && rect.x + rect.w <= width - insets.right);
      assert.ok(rect.y >= insets.top && rect.y + rect.h <= height - insets.bottom);
      if (i) assert.ok(rect.y >= buttons[i - 1].rect.y + buttons[i - 1].rect.h);
    }
    const last = buttons[buttons.length - 1].rect;
    assert.ok(last.y + last.h >= insets.top + (height - insets.top - insets.bottom) * .9);
  }
});
