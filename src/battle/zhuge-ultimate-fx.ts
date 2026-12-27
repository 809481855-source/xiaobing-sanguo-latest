import { drawClearZhugeUltimate } from './zhuge-ultimate-clear-fx.ts';
import atlas from '../../assets/battle/vfx/ultimate-zhuge.json' with { type:'json' };
import { ZHUGE_ULTIMATE as z, zhugeFoot, zhugeOrb, zhugeProgress } from './combat/zhuge-liang-ultimate.ts';
import type { ZhugeAim } from './combat/zhuge-liang-ultimate.ts';
import type { Pos } from './combat/model.ts';

const BODY_SCALE=1.036750909090909;
function paint(ctx: CanvasRenderingContext2D, art: CanvasImageSource, key:keyof typeof atlas,
  index: number, pivot: Pos, scale:number, angle = 0, opacity = 1) {
  const c=atlas[key];
  const [x,y,w,h,dx,dy,dw,dh]=c[Math.min(c.length-1,Math.max(0,Math.floor(index)))];
  ctx.save();
  ctx.translate(pivot.x,pivot.y);
  if(angle) ctx.rotate(angle);
  ctx.globalAlpha *= opacity;
  ctx.drawImage(art,x,y,w,h,dx*scale,dy*scale,dw*scale,dh*scale);
  ctx.restore();
}

/** Calculate the overlay anchor before the later foreground paint, without drawing. */
export function zhugeUltimatePose(aim: ZhugeAim, t: number) {
  if (t < z.transform) return { foot: zhugeFoot(aim, t), visibleBody: true };
  if (t < z.home) return { foot: zhugeOrb(aim, t), visibleBody: false };
  const p = zhugeProgress(t, z.home, z.end);
  return { foot: { x: aim.origin.x, y: aim.origin.y - (p < .55 ? (1-p/.55)*14 : 0) }, visibleBody: true };
}

export function drawZhugeUltimate(ctx: CanvasRenderingContext2D, art: CanvasImageSource, aim: ZhugeAim, t: number,
  clear?: {body?: CanvasImageSource; rings?: CanvasImageSource; air?: CanvasImageSource}) {
  if (clear?.body && clear.rings && clear.air) return drawClearZhugeUltimate(ctx, aim, t, {body: clear.body, rings: clear.rings, air: clear.air});
  const foot=zhugeFoot(aim,t), ball=zhugeOrb(aim,t);
  const angle=Math.atan2(aim.target.y-13-(aim.air.y-101),aim.target.x-aim.air.x);
  if(t<z.transform) {
    const cel=t<.13?0:t<.27?1:t<z.lightning?2:3;
    paint(ctx,art,'north',cel,foot,BODY_SCALE);
    const castPoint={x:foot.x+18,y:foot.y-77};
    if(t>=.49 && t<z.flash) paint(ctx,art,'orb',zhugeProgress(t,.49,z.flash)*4.99,castPoint,.9);
    else if(t>=z.flash && t<z.lightning) paint(ctx,art,'pop',zhugeProgress(t,z.flash,z.lightning)*3.99,castPoint,1.24);
    else if(t>=z.lightning) paint(ctx,art,'lightning',zhugeProgress(t,z.lightning,z.transform)*7.99,castPoint,1.14);
    return { foot, visibleBody:true };
  }
  if(t<z.impact && !aim.impacted) {
    const flicker=Math.floor((t-z.transform)*30)%8;
    paint(ctx,art,'flight',flicker<=4?flicker:8-flicker,ball,1.30,angle);
  }
  if(aim.impacted && t<z.home) {
    const p=zhugeProgress(t,z.impact,z.home);
    paint(ctx,art,'impact',p*9.999,{x:aim.target.x,y:aim.target.y-13},1.66,0,p>.88?1-(p-.88)/.12:1);
  }
  if(t>=z.returnStart && t<z.home) {
    const returning=Math.atan2(aim.origin.y-55-(aim.target.y-13),aim.origin.x-aim.target.x);
    paint(ctx,art,'flight',Math.floor((t-z.returnStart)*24)%5,ball,1.05,returning);
  }
  if(t>=z.home) {
    const p=zhugeProgress(t,z.home,z.end);
    const planted={x:aim.origin.x,y:aim.origin.y-(p<.55?(1-p/.55)*14:0)};
    paint(ctx,art,'south',p<.55?0:1,planted,BODY_SCALE);
    if(p<.30)paint(ctx,art,'pop',2,{x:planted.x,y:planted.y-47},.46,0,(1-p/.30)*.7);
    return {foot:planted,visibleBody:true};
  }
  return {foot:ball,visibleBody:false};
}
