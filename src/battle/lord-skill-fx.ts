import type { Cart } from './combat/model.ts';

type Context = CanvasRenderingContext2D;
const clamp = (p: number) => Math.min(1, Math.max(0, p));
export const LORD_HEAL_FX_TIME = .85;

export function drawLordHeal(ctx: Context, cart: Cart, at: number, amount: number, time: number) {
  const p = clamp((time - at) / LORD_HEAL_FX_TIME);
  if (time < at || p >= 1) return;
  ctx.save();
  ctx.globalAlpha = (1 - p) * .9;
  ctx.strokeStyle = '#bee961'; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.ellipse(cart.x, cart.y, 45 + 53 * p, 13 + 12 * p, 0, 0, 2 * Math.PI); ctx.stroke();
  ctx.strokeStyle = '#e7fcca'; ctx.lineWidth = 2;
  for (const x of [-48, 46]) {
    const y = cart.y - 38 - p * 84;
    ctx.beginPath(); ctx.moveTo(cart.x + x - 6, y); ctx.lineTo(cart.x + x + 6, y);
    ctx.moveTo(cart.x + x, y - 6); ctx.lineTo(cart.x + x, y + 6); ctx.stroke();
  }
  ctx.font = 'bold 30px sans-serif'; ctx.textAlign = 'center'; ctx.lineWidth = 4; ctx.strokeStyle = '#355725';
  ctx.fillStyle = '#efffc6';
  const text = `+${amount}`, y = cart.y - 75 - p * 53;
  ctx.strokeText(text, cart.x, y); ctx.fillText(text, cart.x, y);
  ctx.restore();
}
