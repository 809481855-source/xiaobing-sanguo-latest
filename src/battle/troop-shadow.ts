import type { Soldier } from './combat/model.ts';
import { troopFallOpacity } from './troop-animation.ts';

// Fixed design pixels, independent of body size, atlas frame and flight height.
export const TROOP_SHADOW = { radiusX: 24, radiusY: 7, color: '#392b23', opacity: .22, airOffsetX: 6, offsetY: 2 } as const;

export function drawTroopShadow(ctx: CanvasRenderingContext2D, unit: Soldier, groundY: number, time: number) {
  const opacity = unit.fallAt === undefined ? Number(unit.hp > 0) : troopFallOpacity(unit.fallAt, time);
  if (opacity <= 0) return;
  const { radiusX, radiusY, airOffsetX, offsetY, color } = TROOP_SHADOW;
  ctx.fillStyle = color;
  ctx.globalAlpha = TROOP_SHADOW.opacity * opacity;
  ctx.beginPath();
  ctx.ellipse(unit.x + (unit.airborne ? airOffsetX : 0), groundY + offsetY, radiusX, radiusY, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;
}


// The marker shares the ground shadow's fixed ellipse and never changes unit art or combat geometry.
export function drawTroopTeamMarker(ctx: CanvasRenderingContext2D, unit: Soldier, x: number, footY: number) {
  if (!unit.hp) return;
  const { radiusX, radiusY, offsetY } = TROOP_SHADOW;
  const enemy = unit.team === 'enemy';
  ctx.save();
  ctx.globalAlpha = .82;
  ctx.fillStyle = enemy ? 'rgba(218, 53, 53, .26)' : 'rgba(39, 125, 235, .26)';
  ctx.strokeStyle = enemy ? '#e34242' : '#358fe9';
  ctx.lineWidth = 2;
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.ellipse(x, footY + offsetY, radiusX, radiusY, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}
