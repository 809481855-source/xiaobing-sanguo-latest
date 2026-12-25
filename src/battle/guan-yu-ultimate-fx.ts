import { GENERAL_SCALE, heroSourceEyeHeight } from './hero-attack-atlas.ts';

// Four authored poses and the user-approved held pose share one measured foot anchor.
export const GUAN_BODY_CELL = { width:384, height:320, footX:192, footY:225, eyeToFoot:100 } as const;
export function guanUltimatePoseRect(x: number, y: number) {
  const scale = (heroSourceEyeHeight('hero-guan-yu') ?? 76) * GENERAL_SCALE / GUAN_BODY_CELL.eyeToFoot;
  return { x:x-GUAN_BODY_CELL.footX*scale, y:y-GUAN_BODY_CELL.footY*scale,
    width:GUAN_BODY_CELL.width*scale, height:GUAN_BODY_CELL.height*scale, scale };
}
export function drawGuanUltimateBody(ctx: CanvasRenderingContext2D, image: CanvasImageSource, x: number, y: number, phase: number, opacity: number) {
  const rect=guanUltimatePoseRect(x,y), cell=GUAN_BODY_CELL;
  ctx.save(); ctx.globalAlpha=opacity;
  ctx.drawImage(image, phase*cell.width,0,cell.width,cell.height,rect.x,rect.y,rect.width,rect.height);
  ctx.restore();
}
// User-approved combined character + blade frames. The atlas is a 320/352
// resampling of the aligned preview; shared scale and foot anchor preserve the
// calibrated eye-to-foot height without stretching the circular effect.
export const GUAN_SPIN_CELL = { size:320, columns:6, frames:27, footX:160, footY:230 * 320 / 352, eyeToFoot:70, frameMs:21 } as const;
export function guanUltimateSpinRect(x: number, y: number) {
  const scale = (heroSourceEyeHeight('hero-guan-yu') ?? 76) * GENERAL_SCALE / GUAN_SPIN_CELL.eyeToFoot;
  return { x:x-GUAN_SPIN_CELL.footX*scale, y:y-GUAN_SPIN_CELL.footY*scale,
    width:GUAN_SPIN_CELL.size*scale, height:GUAN_SPIN_CELL.size*scale, scale };
}
export function drawGuanUltimateSpin(ctx: CanvasRenderingContext2D, image: CanvasImageSource, x:number, y:number, age:number, opacity:number) {
  const cell=GUAN_SPIN_CELL, frame=Math.floor(Math.max(0,age)*1000/cell.frameMs)%cell.frames;
  const rect=guanUltimateSpinRect(x,y);
  ctx.save();ctx.globalAlpha=opacity;
  ctx.drawImage(image,(frame%cell.columns)*cell.size,Math.floor(frame/cell.columns)*cell.size,cell.size,cell.size,rect.x,rect.y,rect.width,rect.height);
  ctx.restore();
}
