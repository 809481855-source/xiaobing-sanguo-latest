import assert from 'node:assert/strict';
import test from 'node:test';
import { button } from '../src/battle/hud.ts';
import { drawPortalScene, portalControls } from '../src/story/portal.ts';
import { LAB_EPISODE } from '../src/story/episode.ts';
import { previewHeroBackControlStyle } from '../src/platform/web-preview.ts';
import type { Control, Viewport } from '../src/battle/layout.ts';

function recorder() {
  const labels: { label: string; x: number; y: number; font: string; color: unknown }[] = [];
  const colors: string[] = [];
  const noop = () => {};
  const target: Record<string, unknown> = {};
  const ctx = new Proxy(target, { get: (obj, key) => {
    if (key === 'fillText') return (label: string, x: number, y: number) => labels.push({ label, x, y, font: String(obj.font), color: obj.fillStyle });
    if (key === 'createLinearGradient') return () => ({ addColorStop: noop });
    return obj[String(key)] ?? noop;
  }, set: (obj, key, value) => { obj[String(key)] = value; if (key === 'fillStyle' && typeof value === 'string') colors.push(value); return true; } }) as unknown as CanvasRenderingContext2D;
  return { ctx, labels, colors };
}

test('shared buttons vertically center and fit labels in compact and ordinary controls', () => {
  const { ctx, labels } = recorder();
  const compact: Control = { action: 'close-heroes', label: '\u8fd4\u56de', rect: { x: 10, y: 20, w: 58, h: 28 } };
  button(ctx, compact);
  assert.equal(labels[0].y, 32);
  assert.ok(parseFloat(labels[0].font.replace('bold ', '')) <= 12.48);
  const normal: Control = { action: 'resume', label: '\u7ee7\u7eed', rect: { x: 10, y: 50, w: 200, h: 48 } };
  button(ctx, normal);
  assert.equal(labels[1].y, 72);
  assert.equal(labels[1].font, 'bold 17px sans-serif');
});

test('story destination chooser uses shared warm modal while keeping original actions', () => {
  const view: Viewport = { width: 360, height: 800, dpr: 1 };
  const { ctx, labels, colors } = recorder();
  const revisits = [LAB_EPISODE];
  const actions = portalControls(view, false, revisits).map(item => item.action);
  drawPortalScene(ctx, view, { episode: LAB_EPISODE, seconds: 0, failed: false, revisits });
  assert.deepEqual(actions, ['story-random', 'story-visit:lost-laboratory', 'close-portal']);
  assert.ok(colors.includes('#ffe9bf'), 'shared modal parchment');
  assert.ok(labels.some(label => label.label === '\u9009\u62e9\u7a7f\u8d8a\u76ee\u7684\u5730' && label.color === '#603721'));
});

test('expanded hero back target keeps a boundary above the first card', () => {
  const style = previewHeroBackControlStyle({ x: 20, y: 20, w: 70, h: 28 }, 94);
  assert.match(style.height, /44px/);
  assert.match(style.height, /11\.75%/);
  assert.match(style.top, /11\.75%/);
});
