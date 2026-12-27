import { drawModeBackground } from '../battle/login.ts';
import { modeDockFrame, modeSceneFrame } from './mode-stage.ts';
import { fill, text } from '../battle/hud.ts';
import type { Control, Viewport } from '../battle/layout.ts';

const MODES = [
  { action: 'mode-versus', name: '对战模式', caption: '击毁敌方战车', color: '#8e422c', dark: '#4e261e', light: '#ffd19b' },
  { action: 'mode-challenge', name: '闯关', caption: '守住我方战车', color: '#466148', dark: '#283d2a', light: '#dbe7b2' },
  { action: 'mode-story', name: '剧情模式', caption: '穿越时空 · 治愈首领', color: '#766092', dark: '#473554', light: '#e6c7f4' },
  { action: 'mode-heroes', name: '英雄图鉴', caption: '设置出阵名单', color: '#7e5735', dark: '#4d3625', light: '#ffe0a8' },
] as const;

export function modeMenuLayout(view: Viewport) {
  const { x, y, w, columns, cellW, cellH, gap } = modeDockFrame(view);
  const controls: Control[] = MODES.map(({ action, name }, index) => ({ action, label: name,
    rect: { x: x + index % columns * (cellW + gap), y: y + Math.floor(index / columns) * (cellH + gap), w: cellW, h: cellH },
  }));
  return { controls, statusX: x + w / 2, statusY: y - 11 };
}

export const modeLayout = (view: Viewport): Control[] => modeMenuLayout(view).controls;

function crest(ctx: CanvasRenderingContext2D, x: number, y: number, index: number, color: string) {
  ctx.save();
  ctx.translate(x, y);
  ctx.lineWidth = 2;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = color;
  ctx.beginPath();
  if (index === 3) {
    ctx.moveTo(0, -7); ctx.quadraticCurveTo(-5, -11, -10, -8);
    ctx.lineTo(-10, 6); ctx.quadraticCurveTo(-5, 5, 0, 9);
    ctx.quadraticCurveTo(5, 5, 10, 6); ctx.lineTo(10, -8);
    ctx.quadraticCurveTo(5, -11, 0, -7); ctx.lineTo(0, 9);
  } else if (index === 2) {
    ctx.ellipse(0, 0, 9, 12, .40, 0, 2 * Math.PI);
    ctx.moveTo(4, 2); ctx.quadraticCurveTo(-1, 7, -4, 2); ctx.quadraticCurveTo(-7, -4, 2, -6);
  } else if (index === 1) {
    ctx.moveTo(-10, -7); ctx.lineTo(0, -12); ctx.lineTo(10, -7); ctx.lineTo(9, 3);
    ctx.quadraticCurveTo(7, 8, 0, 12); ctx.quadraticCurveTo(-7, 8, -9, 3); ctx.closePath();
    ctx.moveTo(-4, 0); ctx.lineTo(-1, 4); ctx.lineTo(5, -4);
  } else {
    for (const dir of [-1, 1]) {
      ctx.moveTo(-9 * dir, 10); ctx.lineTo(9 * dir, -10); ctx.lineTo(8 * dir, -3);
      ctx.moveTo(-10 * dir, 4); ctx.lineTo(-4 * dir, 10);
    }
  }
  ctx.stroke();
  ctx.restore();
}

export function drawModes(ctx: CanvasRenderingContext2D, view: Viewport, image: CanvasImageSource | undefined,
  controls: readonly Control[], opacity = 1, drawScene?: () => void) {
  drawModeBackground(ctx, view, image, 0, modeSceneFrame(view));
  drawScene?.();
  if (opacity <= 0) return;
  const fadeTop = modeDockFrame(view).y - 16;
  ctx.save();
  ctx.globalAlpha *= opacity;
  // Keep the road clear; the backing only darkens the foreground under the buttons.
  const backing = ctx.createLinearGradient(0, fadeTop, 0, view.height);
  backing.addColorStop(0, '#21171300');
  backing.addColorStop(.48, '#21171360');
  backing.addColorStop(1, '#211713b8');
  ctx.fillStyle = backing;
  ctx.fillRect(0, fadeTop, view.width, view.height - fadeTop);
  controls.forEach(({ rect: r, disabled }, index) => {
    const mode = MODES[index];
    const tint = ctx.createLinearGradient(r.x, r.y, r.x, r.y + r.h);
    tint.addColorStop(0, mode.color); tint.addColorStop(1, mode.dark);
    ctx.save();
    if (disabled) ctx.globalAlpha *= .7;
    fill(ctx, { ...r, y: r.y + 2 }, 11, '#35241c75');
    fill(ctx, r, 11, mode.light);
    fill(ctx, { x: r.x + 1, y: r.y + 1, w: r.w - 2, h: r.h - 2 }, 10, tint);
    const mid = r.y + r.h / 2;
    const showIcon = r.w >= 108;
    if (showIcon) {
      fill(ctx, { x: r.x + 8, y: mid - 13, w: 27, h: 26 }, 7, '#23160f38');
      ctx.save(); ctx.translate(r.x + 21.5, mid); ctx.scale(.73, .73);
      crest(ctx, 0, 0, index, mode.light); ctx.restore();
    }
    const start = r.x + (showIcon ? 43 : 9);
    const showArrow = r.w >= 126;
    const labelW = Math.max(1, r.x + r.w - start - (showArrow ? 23 : 7));
    text(ctx, mode.name, start, mid - (r.w >= 108 ? 7 : 0), Math.min(17, labelW / mode.name.length), '#fff2da', true, 'left');
    if (r.w >= 108) text(ctx, mode.caption, start, mid + 10, Math.min(11, labelW / mode.caption.length), mode.light, false, 'left');
    if (showArrow) {
      const x = r.x + r.w - 13;
      ctx.beginPath(); ctx.moveTo(x - 2, mid - 4); ctx.lineTo(x + 2, mid); ctx.lineTo(x - 2, mid + 4);
      ctx.strokeStyle = mode.light; ctx.lineWidth = 1.7; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke();
    }
    ctx.restore();
  });
  ctx.restore();
}
