import { clamp, NO_INSETS } from '../battle/layout.ts';
import type { Point, Viewport } from '../battle/layout.ts';

export function menuSpeechLayout(view: Viewport, head: Point, textWidth: number, font: number, bias = 0) {
  const i = view.insets ?? NO_INSETS;
  const left = i.left + 7, right = view.width - i.right - 7;
  const w = Math.min(textWidth + 17, Math.max(1, right - left));
  const h = font + 9;
  const x = clamp(head.x - w / 2 + bias * w, left, right - w);
  const y = Math.max(i.top + 4, head.y - h - 9);
  const r = Math.min(w / 4, h / 2, 8);
  const stem = Math.min(4, w / 8);
  const tx = clamp(head.x, x + r + stem, x + w - r - stem);
  const tipX = clamp(head.x, tx - 10, tx + 10);
  return { x, y, w, h, r, stem, tx, tipX };
}

export function drawMenuSpeech(ctx: CanvasRenderingContext2D, view: Viewport, head: Point,
  line: string, scale: number, opacity: number, bias: number) {
  if (opacity <= 0) return;
  const font = clamp(28 * scale, 12, 17);
  ctx.save();
  ctx.font = `bold ${font}px sans-serif`;
  const textWidth = ctx.measureText?.(line)?.width ?? line.length * font;
  const { x, y, w, h, r, stem, tx, tipX } = menuSpeechLayout(view, head, textWidth, font, bias);
  const right = x + w, bottom = y + h;
  ctx.globalAlpha *= opacity;
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(right, y, right, bottom, r);
  ctx.arcTo(right, bottom, tx + stem, bottom, r);
  ctx.lineTo(tx + stem, bottom);
  ctx.lineTo(tipX, bottom + 6);
  ctx.lineTo(tx - stem, bottom);
  ctx.arcTo(x, bottom, x, y, r);
  ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
  ctx.fillStyle = '#fffdfa';
  ctx.fill();
  ctx.strokeStyle = '#836249';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#432b23';
  ctx.fillText(line, x + w / 2, y + h / 2, Math.max(1, w - 12));
  ctx.restore();
}
