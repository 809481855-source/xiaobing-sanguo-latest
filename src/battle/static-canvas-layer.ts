/** Small, fixed set of reusable raster layers. DOM-less hosts keep the direct Canvas path. */
import type { Rect } from './layout.ts';

type Layer = 'cart-ally' | 'cart-enemy' | 'slots-ally' | 'slots-enemy';
type Entry = { canvas: OffscreenCanvas; context: CanvasRenderingContext2D; bitmap?: ImageBitmap; stamp?: readonly unknown[] };
const caches = new WeakMap<CanvasRenderingContext2D, Map<Layer, Entry> | null>();
const MAX_LAYER_PIXELS = 512_000;

export function drawCachedLayer(ctx: CanvasRenderingContext2D, id: Layer, bounds: Rect, state: readonly unknown[],
  paint: (context: CanvasRenderingContext2D) => void, pieces?: readonly Rect[]) {
  if (!ctx.canvas?.ownerDocument || typeof OffscreenCanvas !== 'function' || ctx.globalAlpha !== 1 || ctx.globalCompositeOperation !== 'source-over' || (ctx.filter && ctx.filter !== 'none')) return false;
  const { a, b, c, d, e, f } = ctx.getTransform();
  if (a <= 0 || d <= 0 || b || c) return false;
  // Paint at the display's exact backing scale and subpixel origin. Never stretch a cached UI layer.
  const left = Math.floor(a * bounds.x + e), top = Math.floor(d * bounds.y + f);
  const width = Math.ceil(a * (bounds.x + bounds.w) + e) - left;
  const height = Math.ceil(d * (bounds.y + bounds.h) + f) - top;
  if (!(width > 0 && height > 0 && width * height <= MAX_LAYER_PIXELS)) return false;
  let cache = caches.get(ctx);
  if (cache === null) return false;
  const x = e - left, y = f - top;
  const stamp = [a, d, x, y, width, height, ctx.imageSmoothingEnabled, ctx.imageSmoothingQuality, ...state];
  try {
    if (!cache) caches.set(ctx, cache = new Map());
    let entry = cache.get(id);
    if (!entry) {
      const canvas = new OffscreenCanvas(width, height);
      const context = canvas.getContext('2d');
      if (!context) { caches.set(ctx, null); return false; }
      // Shared painters use only methods present on both 2D context types.
      cache.set(id, entry = { canvas, context: context as unknown as CanvasRenderingContext2D });
    }
    const { canvas, context } = entry;
    if (!entry.stamp || entry.stamp.length !== stamp.length || !entry.stamp.every((value, i) => value === stamp[i])) {
      entry.stamp = undefined;
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.clearRect(0, 0, width, height);
      context.setTransform(a, 0, 0, d, x, y);
      context.imageSmoothingEnabled = ctx.imageSmoothingEnabled;
      context.imageSmoothingQuality = ctx.imageSmoothingQuality;
      paint(context);
      // Snapshot the small layer once. Drawing the bitmap does not composite another live Canvas.
      const bitmap = canvas.transferToImageBitmap();
      entry.bitmap?.close();
      entry.bitmap = bitmap;
      entry.stamp = stamp;
    }
    const bitmap = entry.bitmap!;
    if (!pieces) ctx.drawImage(bitmap, -x / a, -y / d, width / a, height / d);
    else for (const piece of pieces) {
      // Disjoint runs avoid blending the mostly transparent gaps between slot groups.
      const sx = Math.floor(piece.x * a + x), sy = Math.floor(piece.y * d + y);
      const sw = Math.ceil((piece.x + piece.w) * a + x) - sx;
      const sh = Math.ceil((piece.y + piece.h) * d + y) - sy;
      ctx.drawImage(bitmap, sx, sy, sw, sh, (sx - x) / a, (sy - y) / d, sw / a, sh / d);
    }
    return true;
  } catch {
    // Do not make rendering depend on offscreen canvas allocation or support.
    for (const entry of cache?.values() ?? []) entry.bitmap?.close();
    caches.set(ctx, null);
    return false;
  }
}
