/** Paint hit overlays from small, reusable sprite cels, not a live battle-canvas filter. */
const LEGACY_FILTER = 'brightness(0) saturate(100%) invert(19%) sepia(100%) saturate(7000%) hue-rotate(354deg)';
const GOLD_FILTER = 'brightness(0) saturate(100%) invert(85%) sepia(85%) saturate(650%) hue-rotate(350deg) brightness(104%)';
export type GoldHitStamp = Readonly<{ tone: 'gold' | 'red'; opacity: number }>;
const MAX_PIXELS = 768_000;
const MAX_STAMPS = 96;
type Crop = readonly [x: number, y: number, w: number, h: number];
type Stamp = { image: HTMLCanvasElement; pixels: number };
type Cache = { stamps: Map<string, Stamp>; sources: WeakMap<CanvasImageSource, number>; next: number; pixels: number };
const caches = new WeakMap<Document, Cache>();
const newStamps = new WeakMap<CanvasRenderingContext2D, number>();

/** Throttle optional new backing stores; already cached hit poses remain free to draw. */
export function beginHitStampFrame(ctx: CanvasRenderingContext2D, allowance: number) {
  newStamps.set(ctx, allowance);
}

function getStamp(ctx: CanvasRenderingContext2D, document: Document, source: CanvasImageSource, crop: Crop | undefined, tone: 'gold' | 'red') {
  const size = source as { naturalWidth?: number; naturalHeight?: number; width?: number; height?: number };
  const [x, y, w, h] = crop ?? [0, 0, size.naturalWidth ?? size.width ?? 0, size.naturalHeight ?? size.height ?? 0];
  const pixels = w * h;
  if (!Number.isFinite(pixels) || !(w > 0 && h > 0) || pixels > MAX_PIXELS) return;
  let cache = caches.get(document);
  if (!cache) caches.set(document, cache = { stamps: new Map(), sources: new WeakMap(), next: 0, pixels: 0 });
  let id = cache.sources.get(source);
  if (id === undefined) cache.sources.set(source, id = cache.next++);
  const key = `${id}:${x},${y},${w},${h}:${tone}`;
  const previous = cache.stamps.get(key);
  if (previous) {
    cache.stamps.delete(key);
    cache.stamps.set(key, previous);
    return previous.image;
  }
  const allowance = newStamps.get(ctx);
  if (allowance !== undefined) {
    if (allowance <= 0) return;
    newStamps.set(ctx, allowance - 1);
  }
  while (cache.stamps.size >= MAX_STAMPS || cache.pixels + pixels > MAX_PIXELS) {
    const oldest = cache.stamps.entries().next().value;
    if (!oldest) break;
    cache.stamps.delete(oldest[0]);
    cache.pixels -= oldest[1].pixels;
    // Explicitly release the evicted WebKit backing surface instead of waiting for GC.
    oldest[1].image.width = oldest[1].image.height = 0;
  }
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const stencil = canvas.getContext('2d');
  if (!stencil) { canvas.width = canvas.height = 0; return; }
  stencil.drawImage(source, x, y, w, h, 0, 0, w, h);
  stencil.globalCompositeOperation = 'source-in'; // Keep the authored alpha, including antialiased edges.
  stencil.fillStyle = tone === 'gold' ? '#ffd362' : '#ff0d14';
  stencil.fillRect(0, 0, w, h);
  cache.stamps.set(key, { image: canvas, pixels });
  cache.pixels += pixels;
  return canvas;
}

/** Call with the same geometry/transform as the main sprite. Only the hit overlay is cached. */
export function drawHitStamp(ctx: CanvasRenderingContext2D, image: CanvasImageSource, dx: number, dy: number, dw: number, dh: number, crop?: Crop, effect?: GoldHitStamp) {
  const document = ctx.canvas?.ownerDocument;
  ctx.save();
  try {
    ctx.globalAlpha *= effect?.opacity ?? .6;
    if (document) {
      const stamp = getStamp(ctx, document, image, crop, effect?.tone ?? 'red');
      if (stamp) ctx.drawImage(stamp, dx, dy, dw, dh);
      return; // Do not reintroduce a costly filter spike if a WebView cannot allocate the stamp.
    }
    // Native canvas/fake contexts may not have a document. Keep their existing fallback.
    if (typeof ctx.filter !== 'string') return;
    const filter = effect?.tone === 'gold' ? GOLD_FILTER : LEGACY_FILTER;
    ctx.filter = filter;
    if (ctx.filter !== filter) return;
    if (crop) ctx.drawImage(image, ...crop, dx, dy, dw, dh);
    else ctx.drawImage(image, dx, dy, dw, dh);
  } catch { /* The hit sprite is optional; a failed overlay must not interrupt rendering. */ }
  finally { ctx.restore(); }
}
