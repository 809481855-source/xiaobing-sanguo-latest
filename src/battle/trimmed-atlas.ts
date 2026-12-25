import type { GoldHitStamp } from './hit-stamp.ts';
import { drawHitStamp } from './hit-stamp.ts';
import type { ImageLoader } from './image-loader.ts';
import specs from '../../assets/battle/trimmed-atlases.json' with { type: 'json' };
import recruitSpecs from '../../assets/battle/recruit-atlases.json' with { type: 'json' };

type Atlas = { file: string; cell: number[]; columns: number; frames: readonly (number[] | null)[] };
const sources: Readonly<Partial<Record<string, Atlas>>> = { ...specs, ...recruitSpecs };
const prefix = 'assets/battle/';
const atlasFor = (path: string) => path.startsWith(prefix) ? sources[path.slice(prefix.length)] : undefined;

/** Two clips can share a texture but must never share their logical cell layout. */
class AtlasView {
  readonly image: CanvasImageSource;
  readonly layout: Atlas;

  constructor(image: CanvasImageSource, layout: Atlas) {
    this.image = image;
    this.layout = layout;
  }
}
export type AtlasImage = CanvasImageSource | AtlasView;

export function runtimeAtlas(source: string) {
  const layout = atlasFor(source);
  return layout ? prefix + layout.file : source;
}

export function bindAtlas(source: string, image: CanvasImageSource): AtlasImage {
  const layout = atlasFor(source);
  return layout ? new AtlasView(image, layout) : image;
}

export const atlasImageSource = (atlas: AtlasImage): CanvasImageSource => atlas instanceof AtlasView ? atlas.image : atlas;

/** Cache physical pages, not logical clips; a failed page must remain retryable. */
export function createAtlasLoader(load: ImageLoader) {
  const pages = new Map<string, Promise<CanvasImageSource>>();
  return async (source: string) => {
    const path = runtimeAtlas(source);
    let page = pages.get(path);
    if (!page) {
      page = load(path).catch(error => { pages.delete(path); throw error; });
      pages.set(path, page);
    }
    return bindAtlas(source, await page);
  };
}

/** sx/sy and the destination rectangle still describe the original full cell and its pivot. */
export function drawAtlasCell(ctx: CanvasRenderingContext2D, sprite: AtlasImage,
  sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number, hit: boolean | GoldHitStamp = false) {
  if (!(sprite instanceof AtlasView)) {
    ctx.drawImage(sprite, sx, sy, sw, sh, dx, dy, dw, dh);
    if (hit) drawHitStamp(ctx, sprite, dx, dy, dw, dh, [sx, sy, sw, sh], hit === true ? undefined : hit);
    return;
  }
  const { layout: atlas, image } = sprite;
  if (sx < 0 || sy < 0 || sx / atlas.cell[0] >= atlas.columns) return;
  const frame = atlas.frames[sy / atlas.cell[1] * atlas.columns + sx / atlas.cell[0]];
  if (!frame) return;
  const [x, y, w, h, left, top] = frame;
  const scaleX = dw / sw, scaleY = dh / sh;
  const destX = dx + left * scaleX, destY = dy + top * scaleY;
  ctx.drawImage(image, x, y, w, h, destX, destY, w * scaleX, h * scaleY);
  if (hit) drawHitStamp(ctx, image, destX, destY, w * scaleX, h * scaleY, [x, y, w, h], hit === true ? undefined : hit);
}
