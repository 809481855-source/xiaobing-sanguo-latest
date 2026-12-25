import assert from 'node:assert/strict';
import test from 'node:test';
import type { TestContext } from 'node:test';
import type { Art } from '../src/battle/art.ts';
import { drawCartHealth } from '../src/battle/battle-ui.ts';
import { drawField } from '../src/battle/field.ts';
import { battleLayout } from '../src/battle/layout.ts';
import { drawCachedLayer } from '../src/battle/static-canvas-layer.ts';
import { ChallengeState } from '../src/challenge/state.ts';

const image = () => ({}) as CanvasImageSource;

function canvases(t: TestContext) {
  const mainDraws: { image: CanvasImageSource; args: number[] }[] = [];
  const layers: { width: number; height: number; context: ReturnType<typeof layerContext> }[] = [];
  let snapshots = 0, closed = 0;
  const matrix = { a: 2, b: 0, c: 0, d: 2, e: .5, f: .25 };
  function layerContext() {
    return {
      cleared: 0, draws: [] as CanvasImageSource[], labels: [] as string[], transforms: [] as number[][],
      save() {}, restore() {}, fillRect() {}, strokeText() {},
      clearRect() { this.cleared++; },
      setTransform(...args: number[]) { this.transforms.push(args); },
      drawImage(src: CanvasImageSource) { this.draws.push(src); },
      fillText(label: string) { this.labels.push(label); },
    };
  }
  class Layer {
    context = layerContext();
    width: number;
    height: number;
    constructor(width: number, height: number) { this.width = width; this.height = height; layers.push(this); }
    getContext() { return this.context; }
    transferToImageBitmap() { snapshots++; return { close() { closed++; } }; }
  }
  const original = globalThis.OffscreenCanvas;
  Object.defineProperty(globalThis, 'OffscreenCanvas', { configurable: true, writable: true, value: Layer });
  t.after(() => {
    if (original) globalThis.OffscreenCanvas = original;
    else Reflect.deleteProperty(globalThis, 'OffscreenCanvas');
  });
  const target = {
    canvas: { ownerDocument: {} }, globalAlpha: 1, globalCompositeOperation: 'source-over', filter: 'none',
    imageSmoothingEnabled: true, imageSmoothingQuality: 'low',
    getTransform: () => matrix,
    drawImage(src: CanvasImageSource, ...args: number[]) { mainDraws.push({ image: src, args }); },
    save() {}, restore() {},
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
  };
  const ctx = new Proxy(target, { get: (obj, key) => key in obj ? Reflect.get(obj, key) : () => {} }) as unknown as CanvasRenderingContext2D;
  return { ctx, target, mainDraws, layers, matrix, snapshots: () => [snapshots, closed] };
}

test('cached Canvas layers upsert by backing pixels and content with direct painting on unsupported transforms', t => {
  const { ctx, mainDraws, layers, matrix, snapshots } = canvases(t);
  const rect = { x: 3, y: 5, w: 8, h: 7 };
  let renders = 0;
  const paint = () => renders++;
  assert.equal(drawCachedLayer(ctx, 'cart-ally', rect, [123], paint), true);
  assert.equal(drawCachedLayer(ctx, 'cart-ally', rect, [123], paint), true);
  assert.equal(renders, 1);
  assert.equal(layers.length, 1);
  assert.deepEqual(layers[0].context.transforms.at(-1), [2, 0, 0, 2, -5.5, -9.75]);
  assert.deepEqual(mainDraws[1].args, [2.75, 4.875, 8.5, 7.5]);
  assert.equal(drawCachedLayer(ctx, 'cart-ally', rect, [456], paint), true);
  matrix.a = 3;
  assert.equal(drawCachedLayer(ctx, 'cart-ally', rect, [456], paint), true);
  assert.equal(layers.length, 1);
  assert.equal(renders, 3);
  matrix.b = 1;
  assert.equal(drawCachedLayer(ctx, 'cart-ally', rect, [456], paint), false);
  matrix.b = 0;
  assert.equal(drawCachedLayer(ctx, 'cart-ally', { ...rect, w: 10_000, h: 10_000 }, [456], paint), false);
  ctx.globalAlpha = .6;
  assert.equal(drawCachedLayer(ctx, 'cart-ally', rect, [456], paint), false);
  assert.equal(renders, 3);
  assert.deepEqual(snapshots(), [3, 2], 'close only the superseded bitmaps');
});

test('unchanged cart HP and nickname draw once, and HP, nickname and sprite changes update the cache', t => {
  const { ctx, mainDraws, layers } = canvases(t);
  const digits = image(), base = image(), fill = image();
  const rect = { x: 10, y: 80, w: 107, h: 9 };
  const art: Art = { hud: { 'cart-hp-ally-base': base, 'cart-hp-ally-fill': fill, 'battle-digits': digits } };
  for (let i = 0; i < 3; i++) drawCartHealth(ctx, art, 'ally', rect, 800, 800, 'Player');
  assert.equal(layers.length, 1);
  assert.equal(layers[0].context.cleared, 1);
  assert.ok(layers[0].context.draws.length > 10, 'assembled the original digit, fill and base draws');
  assert.equal(mainDraws.length, 3);
  drawCartHealth(ctx, art, 'ally', rect, 700, 800, 'Player');
  drawCartHealth(ctx, art, 'ally', rect, 700, 800, 'New');
  drawCartHealth(ctx, { ...art, hud: { ...art.hud, 'battle-digits': image() } }, 'ally', rect, 700, 800, 'New');
  assert.deepEqual(layers[0].context.labels, ['Player', 'Player', 'New', 'New']);
  assert.equal(layers[0].context.cleared, 4);
});

test('field caches a slot row until the set of unlocked slots changes', t => {
  const { ctx, mainDraws, layers } = canvases(t);
  const state = new ChallengeState(() => .36, true);
  const view = { width: 390, height: 844, dpr: 1 };
  const art: Art = { hud: { 'hero-slot': image() } };
  state.action('start');
  drawField(ctx, art, state, battleLayout(view), view);
  drawField(ctx, art, state, battleLayout(view), view);
  assert.equal(layers.length, 1);
  assert.equal(layers[0].context.cleared, 1);
  assert.equal(layers[0].context.draws.length, 5);
  assert.equal(layers[0].context.labels.length, 4);
  assert.equal(mainDraws.length, 6, 'three tight row groups avoid blitting empty space');
  const side = state.combat.progression!;
  const original = side.isSlotOpen.bind(side);
  side.isSlotOpen = slot => slot === 2 || original(slot);
  drawField(ctx, art, state, battleLayout(view), view);
  assert.equal(layers[0].context.cleared, 2);
  assert.equal(layers[0].context.labels.length, 7);
  assert.equal(mainDraws.length, 9);
});
