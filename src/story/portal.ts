import { drawModes, modeLayout } from '../app/modes.ts';
import { button, fill, text } from '../battle/hud.ts';
import { NO_INSETS } from '../battle/layout.ts';
import type { Control, Viewport } from '../battle/layout.ts';
import type { StoryEpisode } from './episode.ts';

export const PORTAL_DURATION = 3.9;
/** Fade over the existing story intro; it does not delay the combat timeline. */
export const PORTAL_HANDOFF = .6;
export const PORTAL_DEPARTURE = .22;
export function portalHandoffOpacity(elapsed: number) {
  const p = Math.max(0, Math.min(1, elapsed / PORTAL_HANDOFF));
  return 1 - p * p * (3 - 2 * p);
}
const LAND = 3.12;
const PULL = .96;
const STEPS = [PULL, 1.07, 1.18, 1.3, 1.44, 1.6, 1.78, 1.99, 2.22, 2.48, 2.77, LAND];
const SCAN = ['寻觅时空', '校准星轨', '异界回响', '迷雾散开'];

export function portalPose(elapsed: number, duration = PORTAL_DURATION) {
  const t = Math.min(elapsed, duration);
  const phase = STEPS.findIndex(edge => edge > t) - 1;
  const interval = phase < 0 ? 0 : STEPS[phase + 1] - STEPS[phase];
  const travel = interval ? (t - STEPS[phase]) / interval : 0;
  // Wrist pull and spring return. The original generated lever rotates around its actual hinge.
  const rotation = t < .65 ? 0 : t < .96 ? 1.07 * Math.sin((t - .65) / .31 * Math.PI / 2)
    : t < 1.38 ? 1.07 * Math.cos((t - .96) / .42 * Math.PI / 2) : 0;
  return { phase, travel, rotation, locked: t >= LAND, done: t >= duration };
}

function layout(view: Viewport) {
  const i = view.insets ?? NO_INSETS;
  const safeH = view.height - i.top - i.bottom;
  const size = Math.min(view.width - i.left - i.right - 30, safeH * .60, 520);
  const mid = (view.width + i.left - i.right) / 2;
  const top = i.top + safeH * .47 - size / 2;
  return { mid, top, size, left: mid - size / 2, footer: Math.min(top + size + 14, view.height - i.bottom - 98) };
}

export function portalControls(view: Viewport, failed: boolean, revisits?: readonly StoryEpisode[]): Control[] {
  if (revisits) {
    const inset = view.insets ?? NO_INSETS;
    const center = (view.width + inset.left - inset.right) / 2;
    const w = Math.min(300, view.width - inset.left - inset.right - 40);
    const h = Math.max(28, Math.min(42, (view.height - inset.top - inset.bottom - 86) / (revisits.length + 2) - 8));
    const y = inset.top + (view.height - inset.top - inset.bottom - ((revisits.length + 2) * (h + 8))) / 2 + 14;
    const items: Pick<Control, 'action' | 'label'>[] = [{ action: 'story-random', label: '随机探索' },
      ...revisits.map(({ id, title }) => ({ action: `story-visit:${id}` as const, label: `重访 · ${title}` })),
      { action: 'close-portal', label: '返回' }];
    return items.map((item, index) => ({ ...item, rect: { x: center - w / 2, y: y + (h + 8) * index, w, h } }));
  }
  const { mid, footer } = layout(view);
  const y = footer + 35;
  return failed ? [{ action: 'retry-portal', label: '重试', rect: { x: mid - 102, y, w: 97, h: 38 } },
    { action: 'close-portal', label: '返回', rect: { x: mid + 5, y, w: 97, h: 38 } }]
    : [];
}

export type PortalSession = { episode: StoryEpisode; seconds: number; terrain?: CanvasImageSource; failed: boolean; departureStartedAt?: number; revisits?: readonly StoryEpisode[] };

/** Smooth 20% push-in, finished before the handle starts moving. */
export function portalCamera(elapsed: number) {
  const t = Math.max(0, Math.min(1, elapsed / .65));
  return 1 + .2 * (t * t * (3 - 2 * t));
}

/** Draw the menu and transition in one camera space, including the real machine. */
export function drawPortalScene(ctx: CanvasRenderingContext2D, view: Viewport, portal: PortalSession, background?: CanvasImageSource) {
  if (portal.revisits) {
    drawModes(ctx, view, background, modeLayout(view), 0);
    ctx.save(); ctx.fillStyle = '#161323c4'; ctx.fillRect(0, 0, view.width, view.height); ctx.restore();
    const controls = portalControls(view, false, portal.revisits);
    const first = controls[0].rect, last = controls[controls.length - 1].rect;
    fill(ctx, { x: first.x - 14, y: first.y - 49, w: first.w + 28, h: last.y + last.h - first.y + 63 }, 14, '#3c2929');
    text(ctx, '选择穿越目的地', first.x + first.w / 2, first.y - 24, 19, '#fff1cb', true);
    for (const control of controls) button(ctx, control);
    return;
  }
  const zoom = portal.failed ? 1 : portalCamera(portal.seconds);
  const artworkScale = Math.max(view.width / 720, view.height / 1600);
  const focusX = view.width / 2, focusY = (view.height - 1600 * artworkScale) / 2 + 835 * artworkScale;
  ctx.save();
  ctx.translate(focusX, focusY); ctx.scale(zoom, zoom); ctx.translate(-focusX, -focusY);
  drawModes(ctx, view, background, modeLayout(view), Math.max(0, 1 - portal.seconds / .38));
  drawPortal(ctx, view, portal, background);
  ctx.restore();
}

/** A subdued time-tunnel fade avoids a hard cut or translucent, doubled machine artwork. */
export function drawPortalFade(ctx: CanvasRenderingContext2D, view: Viewport, opacity: number) {
  if (opacity <= 0) return;
  ctx.save(); ctx.globalAlpha = Math.min(1, opacity); ctx.fillStyle = '#102536';
  ctx.fillRect(0, 0, view.width, view.height); ctx.restore();
}

/** Animate the actual menu artwork in place; no decoded video or extra texture is needed. */
export function drawPortal(ctx: CanvasRenderingContext2D, view: Viewport, portal: PortalSession, background?: CanvasImageSource) {
  const { episode, failed, seconds: t } = portal;
  const pose = portalPose(t);
  // Same crop/scale as drawModeBackground: coordinates below are artwork pixels.
  const scale = Math.max(view.width / 720, view.height / 1600);
  const x = (view.width - 900 * scale) / 2, y = (view.height - 1600 * scale) / 2;
  ctx.save();
  ctx.translate(x, y); ctx.scale(scale, scale);
  if (background && t >= .65 && !failed) {
    const intensity = Math.min(1, (t - .65) / .8) * (pose.locked ? .3 : 1);
    // A tiny redraw moves the original machine without moving the background or camera.
    const shakeX = Math.sin(t * 46) * 3 * intensity, shakeY = Math.sin(t * 37) * 2 * intensity;
    ctx.drawImage(background, 218, 640, 478, 446, 218 + shakeX, 640 + shakeY, 478, 446);

    // Cover the original handle with adjacent scenery, then draw the pulled handle at its hinge.
    ctx.drawImage(background, 752, 750, 58, 91, 689, 750, 58, 91);
    ctx.save(); ctx.translate(688, 840); ctx.rotate(pose.rotation * .72);
    ctx.lineCap = 'round'; ctx.strokeStyle = '#3d2927'; ctx.lineWidth = 19;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(27, -51); ctx.stroke();
    ctx.strokeStyle = '#b99a80'; ctx.lineWidth = 11; ctx.stroke();
    ctx.fillStyle = '#672c25'; ctx.beginPath(); ctx.arc(29, -58, 26, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ef5140'; ctx.beginPath(); ctx.arc(29, -61, 21, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffd0a0'; ctx.beginPath(); ctx.arc(23, -69, 6, 0, Math.PI * 2); ctx.fill(); ctx.restore();

    // Reuse the original six illustrated slots as a vertically spinning reel.
    ctx.save(); ctx.beginPath(); ctx.rect(272, 796, 352, 77); ctx.clip();
    if (!pose.locked && t >= .96) {
      const progress = Math.max(0, Math.min(1, (t - .96) / (LAND - .96)));
      // Integrate a smooth velocity curve: accelerate, then coast to a stop.
      const roll = (77 * 14 * (2 * progress * progress - 4 * progress * progress * progress / 3)) % 77;
      for (let row = -1; row <= 1; row++) ctx.drawImage(background, 272, 796, 352, 77, 272, 796 + row * 77 + roll, 352, 77);
      ctx.fillStyle = 'rgba(91,236,235,.13)'; ctx.fillRect(272, 796, 352, 77);
    } else if (pose.locked) {
      ctx.fillStyle = '#f5d59b'; ctx.fillRect(272, 796, 352, 77);
      text(ctx, episode.title, 448, 836, 32, '#56342b', true);
    }
    ctx.restore();
    // Bounded, time-based energy strokes: fixed work per frame and no random jitter.
    if (!pose.locked && t > .98) {
      const power = Math.min(1, (t - .98) / .55, (LAND - t) / .28);
      const pulse = .65 + .35 * Math.sin(t * 7);
      ctx.save();
      ctx.globalAlpha = .3 * power;
      ctx.fillStyle = '#132343'; ctx.fillRect(0, 0, 900, 1600);
      // A luminous portal halo with rotating broken rings behind the reel.
      ctx.translate(450, 630); ctx.rotate(t * 1.45);
      for (let ring = 0; ring < 3; ring++) {
        ctx.strokeStyle = ring === 1 ? '#f5dfa0' : '#56f6f0';
        ctx.lineWidth = ring === 0 ? 9 : 4;
        ctx.globalAlpha = power * pulse * (ring === 0 ? .48 : .7);
        ctx.beginPath(); ctx.ellipse(0, 0, 112 + ring * 27, 39 + ring * 18, 0, ring * 1.7, ring * 1.7 + 4.5); ctx.stroke();
      }
      ctx.restore();
      // Long lightning forks and an inner white core read clearly at phone size.
      ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      for (let i = 0; i < 4; i++) {
        const side = i < 2 ? -1 : 1, offset = (i % 2) * 80;
        const bx = 450 + side * (235 + offset), sway = Math.sin(t * 11 + i * 4) * 18;
        ctx.beginPath(); ctx.moveTo(bx, 495 - offset * .35);
        ctx.lineTo(bx - side * 40 + sway, 565); ctx.lineTo(bx - side * 12 + sway, 582);
        ctx.lineTo(bx - side * 90, 681 + offset * .3);
        ctx.strokeStyle = '#42e9ef'; ctx.globalAlpha = power * .6; ctx.lineWidth = 12; ctx.stroke();
        ctx.strokeStyle = '#e8ffff'; ctx.globalAlpha = power * pulse; ctx.lineWidth = 3.5; ctx.stroke();
      }
      // Energy motes spiral upward with continuous motion instead of per-frame randomness.
      for (let i = 0; i < 18; i++) {
        const travel = (t * (65 + (i % 4) * 15) + i * 47) % 330;
        const angle = i * 2.4 + t * (1.2 + (i % 3) * .3);
        const px = 450 + Math.cos(angle) * (115 + travel * .5), py = 850 - travel;
        ctx.globalAlpha = power * (.35 + .45 * (1 - travel / 330));
        ctx.fillStyle = i % 3 === 0 ? '#ffe099' : '#aaffff';
        ctx.beginPath(); ctx.arc(px, py, 2.5 + i % 3, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }
    if (pose.locked) text(ctx, '坐标已锁定', 450, 1122, 25, '#fff1c4', true);
  }
  ctx.restore();
  if (failed) {
    ctx.save();
    const { mid, footer } = layout(view);
    text(ctx, '时空机器启动失败', mid, footer - 10, 18, '#ffe0a1', true);
    text(ctx, '资源未就绪，请重试。', mid, footer + 11, 13, '#f8dfbb', true);
    for (const control of portalControls(view, true)) button(ctx, control);
    ctx.restore();
  } else if (pose.done && !portal.terrain) {
    text(ctx, '正在准备战场…', view.width / 2, view.height * .72, 14, '#fff1c4', true);
  }
}
