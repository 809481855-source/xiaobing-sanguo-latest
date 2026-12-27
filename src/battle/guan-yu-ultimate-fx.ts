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
// Outer blade orientation measured from the approved combined atlas, indexed by the same spin frame.
export const GUAN_OUTER_ANGLES = [1.2629492101527482, 0.5217371885452802, -0.7173207308026956, -1.4310889509719456, 3.8056280197078345, 2.9007340626209093, 1.8037483042389124, 1.2149027169416609, 0.19989813405775547, -0.8888549790472946, 3.8112435734152075, 3.045085097504364, 2.1931219172029746, 1.533515514361545, 0.4793908846103466, -0.17421607253314408, -1.4310889509719456, 3.8056280197078345, 2.9007340626209093, 1.8037483042389124, 1.2149027169416609, 0.19989813405775547, -0.8888549790472946, 3.8112435734152075, 3.045085097504364, 2.1931219172029746, 1.533515514361545] as const;
export function drawGuanUltimateSpin(ctx: CanvasRenderingContext2D, image: CanvasImageSource, x:number, y:number, age:number, opacity:number, outer?: CanvasImageSource) {
  const cell=GUAN_SPIN_CELL, frame=Math.floor(Math.max(0,age)*1000/cell.frameMs)%cell.frames;
  const rect=guanUltimateSpinRect(x,y);
  if (outer) {
    ctx.save(); ctx.globalAlpha=opacity;
    ctx.translate(rect.x + 160*rect.scale, rect.y + 160*rect.scale);
    ctx.scale(520*rect.scale/256, 380*rect.scale/256);
    ctx.rotate(GUAN_OUTER_ANGLES[frame]);
    ctx.drawImage(outer,-128,-128,256,256);
    ctx.restore();
  }
  ctx.save();ctx.globalAlpha=opacity;
  ctx.drawImage(image,(frame%cell.columns)*cell.size,Math.floor(frame/cell.columns)*cell.size,cell.size,cell.size,rect.x,rect.y,rect.width,rect.height);
  ctx.restore();
}
