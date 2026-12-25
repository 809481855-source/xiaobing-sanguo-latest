import type { Soldier } from './combat/model.ts';

/** Challenge-only air-drop ornament, drawn behind the unchanged recruit sprite. */
export function drawAirdropBalloon(ctx: CanvasRenderingContext2D, unit: Soldier, x: number, footY: number, bodyHeight: number, time: number) {
  if (!unit.hp || unit.airborne) return;
  const flying = !!unit.entry?.airdrop;
  const age = unit.airdropLandedAt === undefined ? Infinity : time - unit.airdropLandedAt;
  if (!flying && (age < 0 || age >= .32)) return;
  const anchorX = x, anchorY = footY - bodyHeight * .58;
  const balloonX = x, balloonY = footY - bodyHeight - 45;
  ctx.save();
  if (flying) {
    ctx.strokeStyle = '#2c2424'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(anchorX, anchorY); ctx.lineTo(balloonX, balloonY + 27); ctx.stroke();
    ctx.fillStyle = '#efaaa5'; ctx.strokeStyle = '#884e4f'; ctx.lineWidth = 2.25;
    ctx.beginPath(); ctx.ellipse(balloonX, balloonY, 18.9, 23.4, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#f9d7ce'; ctx.beginPath(); ctx.ellipse(balloonX - 6.3, balloonY - 9, 4.5, 8.1, .45, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#c87d7a'; ctx.beginPath(); ctx.moveTo(balloonX, balloonY + 21.6); ctx.lineTo(balloonX - 3.6, balloonY + 27); ctx.lineTo(balloonX + 4.5, balloonY + 27); ctx.closePath(); ctx.fill();
  } else {
    const p = age / .32;
    ctx.globalAlpha = 1 - p; ctx.strokeStyle = '#e99b99'; ctx.lineWidth = 3;
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4, r = 12 + 20 * p;
      ctx.beginPath(); ctx.moveTo(balloonX + Math.cos(a) * r, balloonY + Math.sin(a) * r);
      ctx.lineTo(balloonX + Math.cos(a) * (r + 7), balloonY + Math.sin(a) * (r + 7)); ctx.stroke();
    }
  }
  ctx.restore();
}
