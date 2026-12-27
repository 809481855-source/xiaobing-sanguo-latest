import type { Rect } from '../battle/layout.ts';

export const PREVIEW_SIZE = { width: 720, height: 1600 };
export const PREVIEW_VIEW = { width: PREVIEW_SIZE.width / 2, height: PREVIEW_SIZE.height / 2 };

export function previewSize(width: number, height: number) {
  const scale = Math.max(0, Math.min(width / PREVIEW_SIZE.width, height / PREVIEW_SIZE.height));
  const displayWidth = PREVIEW_SIZE.width * scale;
  return { width: displayWidth, height: PREVIEW_SIZE.height * scale, scale, sceneScale: displayWidth / PREVIEW_VIEW.width };
}

/** Keep high-density phones from rasterizing a 3x bitmap every frame. Source art is unchanged. */
export function previewDpr(devicePixelRatio: number, sceneScale: number, phone: boolean) {
  const density = Math.max(1, devicePixelRatio);
  const cap = phone ? 2 : Infinity;
  return Math.min(density, cap) * sceneScale;
}

/** Keep the touch overlay in the same logical coordinate system without transforming the canvas. */
export function previewControlStyle(rect: Rect) {
  return { left: `${100 * rect.x / PREVIEW_VIEW.width}%`, top: `${100 * rect.y / PREVIEW_VIEW.height}%`,
    width: `${100 * rect.w / PREVIEW_VIEW.width}%`, height: `${100 * rect.h / PREVIEW_VIEW.height}%` };
}

/** Expand the Web pause hit target without changing its drawn face. The frame
 * is inside browser safe-area padding, and CSS updates on viewport resize. */
export function previewPauseControlStyle(rect: Rect) {
  const axis = (pos: number, size: number, extent: number) => {
    const center = 100 * (pos + size / 2) / extent;
    const percent = 100 * size / extent;
    // Leave room for the 3px focus outline plus its 3px offset. On an
    // extremely small frame, shrink the target instead of overflowing it.
    const inset = 'min(6px, 50%)';
    const length = `min(max(0px, calc(100% - 12px)), max(44px, ${percent}%))`;
    const start = `clamp(${inset}, calc(${center}% - max(22px, ${percent / 2}%)), max(${inset}, calc(100% - ${inset} - ${length})))`;
    return { start, length };
  };
  const x = axis(rect.x, rect.w, PREVIEW_VIEW.width), y = axis(rect.y, rect.h, PREVIEW_VIEW.height);
  return { left: x.start, top: y.start, width: x.length, height: y.length };
}

/** Enlarge the collection back button on short displays, stopping above the
 * first hero card so a larger touch target never steals card interactions. */
export function previewHeroBackControlStyle(rect: Rect, firstCardTop: number) {
  const x = previewPauseControlStyle(rect);
  const center = 100 * (rect.y + rect.h / 2) / PREVIEW_VIEW.height;
  const height = 100 * rect.h / PREVIEW_VIEW.height;
  const boundary = 100 * firstCardTop / PREVIEW_VIEW.height;
  const inset = 'min(6px, 50%)';
  const length = `min(max(44px, ${height}%), max(0px, calc(${boundary}% - 12px)))`;
  const top = `clamp(${inset}, calc(${center}% - max(22px, ${height / 2}%)), max(${inset}, calc(${boundary}% - 6px - ${length})))`;
  return { ...x, top, height: length };
}

export function setupWebPreview(resizeBattle: (dpr: number) => void) {
  const viewport = document.querySelector<HTMLElement>('#preview-viewport')!;
  const frame = document.querySelector<HTMLElement>('#preview-frame')!;
  const coarse = window.matchMedia('(pointer: coarse)');
  let lastWidth = 0, lastHeight = 0, lastDpr = 0;

  function update() {
    const available = viewport.getBoundingClientRect();
    const { width, height, sceneScale } = previewSize(available.width, available.height);
    if (sceneScale <= 0) return;
    if (width !== lastWidth || height !== lastHeight) {
      lastWidth = width; lastHeight = height;
      Object.assign(frame.style, { width: `${width}px`, height: `${height}px` });
    }
    const dpr = previewDpr(window.devicePixelRatio, sceneScale, coarse.matches);
    if (dpr !== lastDpr) { lastDpr = dpr; resizeBattle(dpr); }
  }

  new ResizeObserver(update).observe(viewport);
  window.addEventListener('resize', update);
  coarse.addEventListener?.('change', update);
  update();
}
