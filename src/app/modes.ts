import { drawModeBackground } from '../battle/login.ts';
import { fill, text } from '../battle/hud.ts';
import { clamp, NO_INSETS } from '../battle/layout.ts';
import type { Control, Viewport } from '../battle/layout.ts';

const MODES = [
  { action: 'mode-versus', name: '对战模式', caption: '两军交锋 · 击毁敌方战车', color: '#8e422c', dark: '#4e261e', light: '#ffd19b' },
  { action: 'mode-challenge', name: '闯关', caption: '抵御来袭 · 守护我方战车', color: '#466148', dark: '#283d2a', light: '#dbe7b2' },
  { action: 'mode-story', name: '剧情模式', caption: '穿越时空 · 治愈异界首领', color: '#766092', dark: '#473554', light: '#e6c7f4' },
  { action: 'mode-heroes', name: '英雄图鉴', caption: '查看英雄 · 设置出阵名单', color: '#7e5735', dark: '#4d3625', light: '#ffe0a8' },
] as const;

export function modeLayout(view: Viewport): Control[] {
  const i = view.insets ?? NO_INSETS;
  const w = Math.min(280, Math.max(1, view.width - i.left - i.right - 48));
  const safeH = view.height - i.top - i.bottom;
  const h = clamp(safeH * .075, 48, 64);
  const gap = 8;
  const bottom = i.top + safeH - Math.max(16, safeH * .045);
  const y = Math.max(i.top + 36, bottom - MODES.length * h - (MODES.length - 1) * gap);
  return MODES.map(({ action, name }, index) => ({ action, label: name,
    rect: { x: (view.width + i.left - i.right - w) / 2, y: y + index * (h + gap), w, h },
  }));
}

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

export function drawModes(ctx: CanvasRenderingContext2D, view: Viewport, image: CanvasImageSource | undefined, controls: readonly Control[], opacity = 1) {
  drawModeBackground(ctx, view, image);
  const first = controls[0].rect;
  ctx.save();
  ctx.globalAlpha = opacity;
  text(ctx, '选择玩法', first.x + first.w / 2, first.y - 20, 16, '#ffe4af', true);
  controls.forEach(({ rect: r }, index) => {
    const mode = MODES[index];
    const tint = ctx.createLinearGradient(r.x, r.y, r.x, r.y + r.h);
    tint.addColorStop(0, mode.color); tint.addColorStop(1, mode.dark);
    fill(ctx, { ...r, y: r.y + 4 }, 13, '#221a16');
    fill(ctx, r, 13, mode.light);
    fill(ctx, { x: r.x + 2, y: r.y + 2, w: r.w - 4, h: r.h - 4 }, 11, tint);
    const mid = r.y + r.h / 2;
    fill(ctx, { x: r.x + 11, y: mid - 16, w: 32, h: 32 }, 7, mode.dark);
    crest(ctx, r.x + 27, mid, index, mode.light);
    text(ctx, mode.name, r.x + 53, mid - 9, 20, '#fff1d3', true, 'left');
    text(ctx, mode.caption, r.x + 53, mid + 12, Math.min(11, r.w * .041), mode.light, false, 'left');
    text(ctx, '›', r.x + r.w - 19, mid - 1, 22, mode.light, true);
  });
  ctx.restore();
}
