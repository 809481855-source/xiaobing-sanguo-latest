import { DESIGN } from './catalog.ts';
import type { Viewport } from './layout.ts';

export function drawTerrain(ctx: CanvasRenderingContext2D, image: CanvasImageSource | undefined, view: Viewport, x = 0, y = 0) {
  // Source PNGs may contain partial alpha; clear the previous frame beneath them.
  ctx.fillStyle = '#ffbc80';
  ctx.fillRect(0, 0, view.width, view.height);
  if (image) {
    // Bleed just enough terrain around the viewport so recoil never exposes a canvas edge.
    const cover = Math.max((view.width + 2 * Math.abs(x)) / DESIGN.width, (view.height + 2 * Math.abs(y)) / DESIGN.height);
    const w = DESIGN.width * cover, h = DESIGN.height * cover;
    ctx.drawImage(image, (view.width - w) / 2 + x, (view.height - h) / 2 + y, w, h);
  }
}
