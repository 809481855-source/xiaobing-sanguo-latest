import { LOGIN_IMAGES } from '../resources.ts';
import type { Rect, Viewport } from './layout.ts';

export { LOGIN_IMAGES };
// The mode artwork keeps 90 source pixels of bleed on each side of a 720-wide stage.
export const LOGIN_IMAGE_SIZE = { width: 900, height: 1600 } as const;
export const MODE_STAGE_SIZE = { width: 720, height: 1600 } as const;

/** Keep the whole machine and the near road visible even on wider devices. */
export function modeArtworkFrame(view: Viewport) {
  const { width, height } = view;
  const scale = Math.max(Math.min(width, height * .50) / MODE_STAGE_SIZE.width, height / MODE_STAGE_SIZE.height);
  const w = LOGIN_IMAGE_SIZE.width * scale, h = LOGIN_IMAGE_SIZE.height * scale;
  return { x: (width - w) / 2, y: (height - h) / 2, w, h, scale };
}

/** offset is in artwork pixels; clamp to the available bleed to avoid exposing an edge. */
export function drawModeBackground(ctx: CanvasRenderingContext2D, view: Viewport, image?: CanvasImageSource, offset = 0, frame = modeArtworkFrame(view)) {
  const { width, height } = view;
  const { x, y, w, h, scale } = frame;
  const bleed = Math.max(0, -x);
  const shift = Math.max(-bleed, Math.min(bleed, offset * scale));
  ctx.save();
  ctx.fillStyle = image ? '#211713' : '#bb8c91';
  ctx.fillRect(0, 0, width, height);
  if (image) ctx.drawImage(image, x + shift, y, w, h);
  ctx.restore();
}

// Button artwork and lettering are exported independently from the layered PSD.
export const LOGIN_PSD_SIZE = { width: 720, height: 1600 } as const;
export const LOGIN_PSD_BUTTONS = {
  enter: { x: 168, y: 1213, w: 382, h: 156 },
  settings: { x: 62, y: 182, w: 56, h: 56 },
} as const;

export function loginArtworkLayout(view: Viewport) {
  const scale = Math.min(view.width / LOGIN_PSD_SIZE.width, view.height / LOGIN_PSD_SIZE.height);
  return { x: (view.width - LOGIN_PSD_SIZE.width * scale) / 2,
    y: (view.height - LOGIN_PSD_SIZE.height * scale) / 2, scale,
    w: LOGIN_PSD_SIZE.width * scale, h: LOGIN_PSD_SIZE.height * scale };
}

export function loginArtworkRect(view: Viewport, rect: Rect): Rect {
  const frame = loginArtworkLayout(view);
  return { x: frame.x + rect.x * frame.scale, y: frame.y + rect.y * frame.scale,
    w: rect.w * frame.scale, h: rect.h * frame.scale };
}

export function drawLogin(ctx: CanvasRenderingContext2D, view: Viewport, image?: CanvasImageSource,
  buttons: readonly (CanvasImageSource | undefined)[] = [], pressed?: 'enter' | 'open-settings') {
  const frame = loginArtworkLayout(view);
  ctx.save();
  ctx.fillStyle = '#211713';
  ctx.fillRect(0, 0, view.width, view.height);
  if (image) ctx.drawImage(image, frame.x, frame.y, frame.w, frame.h);
  const drawButton = (art: CanvasImageSource | undefined, rect: Rect, down: boolean) => {
    if (!art) return;
    const r = loginArtworkRect(view, rect), scale = down ? .94 : 1;
    const w = r.w * scale, h = r.h * scale;
    ctx.save();
    if (down) ctx.globalAlpha *= .88;
    ctx.drawImage(art, r.x + (r.w - w) / 2, r.y + (r.h - h) / 2 + (down ? 2 * frame.scale : 0), w, h);
    ctx.restore();
  };
  drawButton(buttons[0], LOGIN_PSD_BUTTONS.enter, pressed === 'enter');
  drawButton(buttons[1], LOGIN_PSD_BUTTONS.settings, pressed === 'open-settings');
  ctx.restore();
}
