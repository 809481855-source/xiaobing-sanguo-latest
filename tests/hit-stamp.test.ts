import assert from 'node:assert/strict';
import test from 'node:test';
import { beginHitStampFrame, drawHitStamp } from '../src/battle/hit-stamp.ts';
import specs from '../assets/battle/trimmed-atlases.json' with { type: 'json' };
import { bindAtlas, drawAtlasCell } from '../src/battle/trimmed-atlas.ts';

function webCanvas() {
  const stamps: { width: number; height: number }[] = [];
  const masks: { source: unknown[]; mode: string; color: string }[] = [];
  const draws: { params: unknown[]; alpha: number }[] = [];
  const document = { createElement() {
    const stencil = { width: 0, height: 0, getContext() {
      return {
        globalCompositeOperation: 'source-over', fillStyle: '', source: [] as unknown[],
        drawImage(...args: unknown[]) { this.source = args; },
        fillRect() { masks.push({ source: this.source, mode: this.globalCompositeOperation, color: this.fillStyle }); },
      };
    } };
    stamps.push(stencil);
    return stencil;
  } };
  const context = {
    canvas: { ownerDocument: document }, globalAlpha: .8,
    set filter(_: string) { assert.fail('the main Web Canvas must not execute a hit color filter'); },
    save() {}, restore() { this.globalAlpha = .8; },
    drawImage(...params: unknown[]) { draws.push({ params, alpha: this.globalAlpha }); },
  };
  return { ctx: context as unknown as CanvasRenderingContext2D, stamps, masks, draws };
}

test('web impact tint reuses a bounded cropped alpha stamp without a screen filter', () => {
  const { ctx, stamps, masks, draws } = webCanvas();
  const sheet = { naturalWidth: 1280, naturalHeight: 720 } as CanvasImageSource;
  for (let i = 0; i < 8; i++) drawHitStamp(ctx, sheet, i, 22, 51, 32, [64, 16, 41, 25]);
  assert.equal(stamps.length, 1, 'one tint rasterization for eight repeated frames');
  assert.deepEqual([stamps[0].width, stamps[0].height], [41, 25]);
  assert.deepEqual(masks, [{ source: [sheet, 64, 16, 41, 25, 0, 0, 41, 25], mode: 'source-in', color: '#ff0d14' }]);
  assert.deepEqual(draws[7], { params: [stamps[0], 7, 22, 51, 32], alpha: .48 });
  assert.equal(ctx.globalAlpha, .8);
  for (let i = 1; i <= 96; i++) drawHitStamp(ctx, sheet, 0, 0, 20, 20, [i, 40, 20, 20]);
  drawHitStamp(ctx, sheet, 0, 0, 51, 32, [64, 16, 41, 25]);
  assert.equal(stamps.length, 98, 'the least-recently used tint is evicted instead of growing without bound');
});

test('a packed attack cel and its red flash share the same world-space footprint', () => {
  const { ctx, stamps, masks, draws } = webCanvas();
  const spec = specs['troop-attacks/ally-guard.png'];
  const page = {} as CanvasImageSource;
  const image = bindAtlas('assets/battle/troop-attacks/ally-guard.png', page);
  const index = spec.frames.findIndex(Boolean);
  const [w, h] = spec.cell;
  const [x, y, width, height] = spec.frames[index]!;
  drawAtlasCell(ctx, image, index % spec.columns * w, Math.floor(index / spec.columns) * h, w, h, 12, 90, w / 2, h / 2, true);
  assert.equal(draws.length, 2);
  assert.equal(draws[0].params[0], page);
  assert.equal(draws[1].params[0], stamps[0]);
  assert.deepEqual(draws[1].params.slice(1), draws[0].params.slice(5));
  assert.deepEqual(masks[0].source.slice(1, 5), [x, y, width, height]);
});


test('mobile permits only two new hit backing surfaces in one paint, without suppressing cache hits', () => {
  const { ctx, stamps, draws } = webCanvas();
  const sheet = {} as CanvasImageSource;
  const draw = (i: number) => drawHitStamp(ctx, sheet, 0, 0, 20, 20, [i, 20, 20, 20]);
  beginHitStampFrame(ctx, 2);
  for (const i of [1, 2, 3, 4, 1, 2]) draw(i);
  assert.equal(stamps.length, 2);
  assert.equal(draws.length, 4);
  beginHitStampFrame(ctx, 2);
  draw(3);
  assert.equal(stamps.length, 3);
  for (let i = 4; i <= 105; i++) { beginHitStampFrame(ctx, 2); draw(i); }
  assert.equal(stamps[0].width, 0, 'the evicted backing canvas does not wait for garbage collection');
  assert.equal(stamps.filter(stamp => stamp.width > 0).length, 96);
});


test('gold cash-out uses the exact same packed sprite alpha and footprint; ordinary hits remain red', () => {
  const { ctx, masks, draws, stamps } = webCanvas();
  const image = bindAtlas('assets/battle/troop-attacks/ally-guard.png', {} as CanvasImageSource);
  const s = specs['troop-attacks/ally-guard.png'];
  const [w, h] = s.cell, i = s.frames.findIndex(Boolean);
  const x = i % s.columns * w, y = Math.floor(i / s.columns) * h;
  drawAtlasCell(ctx, image, x, y, w, h, 20, 70, w / 2, h / 2, true);
  drawAtlasCell(ctx, image, x, y, w, h, 20, 70, w / 2, h / 2, { tone: 'gold', opacity: .75 });
  drawAtlasCell(ctx, image, x, y, w, h, 20, 70, w / 2, h / 2, { tone: 'gold', opacity: .25 });
  assert.deepEqual(masks.map(mask => [mask.mode, mask.color]), [['source-in', '#ff0d14'], ['source-in', '#ffd362']]);
  assert.deepEqual(masks[0].source, masks[1].source);
  assert.deepEqual(draws[1].params.slice(1), draws[3].params.slice(1));
  assert.ok(Math.abs(draws[3].alpha - .60) < 1e-8);
  assert.equal(draws[5].params[0], stamps[1]);
  assert.equal(draws[5].alpha, .2);
});
