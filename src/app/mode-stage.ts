import { clamp, NO_INSETS } from '../battle/layout.ts';
import { modeArtworkFrame } from '../battle/login.ts';
import type { Viewport } from '../battle/layout.ts';

// Includes the lowest chase footfall, its ground shadow, and a small buffer in artwork pixels.
export const MODE_ROAD_CLEAR_Y = 1324;

export function modeDockFrame(view: Viewport) {
  const i = view.insets ?? NO_INSETS;
  const safeW = view.width - i.left - i.right;
  const safeH = view.height - i.top - i.bottom;
  const columns = safeW >= 520 && safeW >= safeH * 1.25 ? 4 : 2;
  const rows = 4 / columns;
  const gap = 8;
  const w = Math.max(10, Math.min(columns === 4 ? 680 : 372, safeW - 28));
  const h = clamp(safeH * .061, 44, 52);
  const x = (view.width + i.left - i.right - w) / 2;
  const y = view.height - i.bottom - 10 - (h * rows + gap * (rows - 1));
  return { x, y, w, columns, gap, cellW: (w - (columns - 1) * gap) / columns, cellH: h };
}

/** Preserve the original crop whenever possible; pan up only if the dock would cover the road. */
export function modeSceneFrame(view: Viewport) {
  const frame = modeArtworkFrame(view);
  const dockTop = modeDockFrame(view).y;
  const y = Math.min(frame.y, dockTop - 22 - MODE_ROAD_CLEAR_Y * frame.scale);
  return { ...frame, y };
}
