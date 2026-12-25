import { drawShellImpact } from './cannon-fx.ts';
import { ORDER_VOLLEY } from './combat/level.ts';
import type { CombatSimulation } from './combat/simulation.ts';

type Volley = NonNullable<CombatSimulation['orderVolley']>;

/** The telegraph uses exactly the same radius/center as the hit resolver. */
export function drawOrderGround(ctx: CanvasRenderingContext2D, order: Volley | undefined, time: number) {
  if (!order || time < order.at) return;
  const age = time - order.fireAt;
  if (age >= .32 || (age >= 0 && !order.resolved)) return;
  ctx.save();
  ctx.globalAlpha = age >= 0 ? 1 - age / .32 : .75;
  ctx.fillStyle = age >= 0 ? 'rgba(255,163,61,.15)' : 'rgba(219,82,37,.16)';
  ctx.strokeStyle = age >= 0 ? '#fff1bc' : '#ab4825';
  ctx.lineWidth = age >= 0 ? 5 : 3;
  if (age < 0) ctx.setLineDash?.([11, 7]);
  ctx.beginPath(); ctx.arc(order.x, order.y, ORDER_VOLLEY.radius, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.restore();
}

export function drawOrderImpact(ctx: CanvasRenderingContext2D, order: Volley | undefined, time: number) {
  if (!order?.resolved || time >= order.fireAt + ORDER_VOLLEY.visualTime) return;
  drawShellImpact(ctx, { x: order.x, y: order.y - 12, groundY: order.y, kind: 'shell', team: 'ally',
    at: order.fireAt, direction: { dirX: 0, dirY: 1 } }, time);
}
