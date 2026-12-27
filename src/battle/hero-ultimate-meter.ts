import { heroUltimateReady } from './combat/hero-ultimate.ts';
﻿import type { HeroUltimateState } from './combat/hero-ultimate.ts';

/** Interface only: the skill's aura and attack art are separate assets. */
export function drawHeroUltimateMeter(ctx: CanvasRenderingContext2D, energy: HeroUltimateState, x: number, y: number, time: number) {
  const cast = energy.cast;
  const ready = heroUltimateReady(energy, time);
  const fill = cast ? Math.max(0, Math.min(1, (time - cast.startedAt) / (cast.releaseAt - cast.startedAt))) : Math.max(0, Math.min(1, 1 - ((energy.cooldownReadyAt ?? time) - time) / (energy.cooldownSeconds ?? 1)));
  const width = 54;
  ctx.save();
  ctx.fillStyle = '#2b2019';
  ctx.fillRect(x - width / 2 - 1, y - 1, width + 2, 7);
  ctx.fillStyle = ready ? '#ffe092' : '#e1ae4c';
  ctx.fillRect(x - width / 2, y, width * fill, 5);
  {
    const label = cast ? '\u84c4\u529b' : ready ? '\u70b9\u51fb\u91ca\u653e' : `${Math.max(0, Math.ceil((energy.cooldownReadyAt ?? time) - time))}s`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.font = ready || cast ? 'bold 16px sans-serif' : 'bold 13px sans-serif';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#322016';
    ctx.strokeText(label, x, y - 2);
    ctx.fillStyle = '#ffe6a6';
    ctx.fillText(label, x, y - 2);
  }
  ctx.restore();
}
