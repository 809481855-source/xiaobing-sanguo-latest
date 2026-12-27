import bodyAtlas from '../../assets/battle/vfx/ultimate-zhuge-body-clear.json' with { type: 'json' };
import ringsAtlas from '../../assets/battle/vfx/ultimate-zhuge-rings.json' with { type: 'json' };
import airAtlas from '../../assets/battle/vfx/ultimate-zhuge-rings-air.json' with { type: 'json' };
import { ZHUGE_ULTIMATE as z, zhugeFoot, zhugeOrb, zhugeProgress } from './combat/zhuge-liang-ultimate.ts';
import type { ZhugeAim } from './combat/zhuge-liang-ultimate.ts';
import type { Pos } from './combat/model.ts';

type ClearArt = {body: CanvasImageSource; rings: CanvasImageSource; air: CanvasImageSource};
const BODY_SCALE = 1.036750909090909, VFX_SCALE = 1.5;

/** Previously reviewed high-resolution art. All timing and target positions remain in CombatCore. */
export function drawClearZhugeUltimate(ctx: CanvasRenderingContext2D, aim: ZhugeAim, t: number, art: ClearArt) {
  const body = (key: keyof typeof bodyAtlas, frame: number, foot: Pos) => {
    const [x,y,w,h,dx,dy,dw,dh] = bodyAtlas[key][frame];
    ctx.drawImage(art.body,x,y,w,h,foot.x+dx*BODY_SCALE,foot.y+dy*BODY_SCALE,dw*BODY_SCALE,dh*BODY_SCALE);
  };
  const ring = (cel: number, pos: Pos, width: number, angle=0, opacity=1, aspect=1) => {
    if(opacity<=0) return;
    const [x,y,w,h,ax,ay] = ringsAtlas.cells[cel], rw=width*VFX_SCALE, rh=rw*h/w*aspect;
    ctx.save(); ctx.translate(pos.x,pos.y); ctx.rotate(angle); ctx.globalAlpha *= opacity;
    ctx.drawImage(art.rings,x,y,w,h,-ax*rw,-ay*rh,rw,rh); ctx.restore();
  };
  if(t<z.transform) {
    const foot=zhugeFoot(aim,t), cel=t<.13?0:t<.27?1:t<z.lightning?2:3;
    body('north',cel,foot);
    const point={x:foot.x+18,y:foot.y-77};
    if(t>=.49 && t<z.flash) {
      const q=zhugeProgress(t,.49,z.flash); ring(0,point,33+52*q,-t*1.5,.5+.5*q);
    } else if(t>=z.flash && t<z.lightning) {
      const p=zhugeProgress(t,z.flash,z.lightning); ring(0,point,100+24*p,-t*.8,.92);
    } else if(t>=z.lightning) {
      const p=zhugeProgress(t,z.lightning,z.transform), pulse=Math.sin(p*Math.PI);
      ring(0,point,100+19*p+11*pulse,-.28*p,.76);
      const [x,y,w,h,ax,ay]=airAtlas.cells[Math.min(airAtlas.cells.length-1,Math.floor(p*airAtlas.cells.length))];
      const rw=(208+36*pulse)*VFX_SCALE, rh=rw*h/w*.89;
      ctx.save();ctx.globalAlpha *= .87+.13*pulse;
      ctx.drawImage(art.air,x,y,w,h,point.x-ax*rw,point.y-ay*rh,rw,rh);ctx.restore();
    }
    return {foot,visibleBody:true};
  }
  const ball=zhugeOrb(aim,t);
  if(t<z.impact && !aim.impacted) {
    const angle=Math.atan2(aim.target.y-13-(aim.air.y-101),aim.target.x-aim.air.x);
    ring(1,ball,(135+28*zhugeProgress(t,z.transform,z.impact))*1.4,angle,1,.95);
  }
  if(aim.impacted && t<z.home) {
    const since=Math.max(0,t-z.impact), hit={x:aim.target.x,y:aim.target.y-13};
    const bloom=zhugeProgress(since,0,.12), off=zhugeProgress(since,.055,.32);
    const afterIn=zhugeProgress(since,.08,.24), afterOut=zhugeProgress(since,.34,z.home-z.impact);
    ring(3,hit,z.radius*(1.80+.27*afterIn),0,.8*afterIn*(1-afterOut),.72);
    ring(2,hit,z.radius*(1.96+.14*bloom),0,1-off,.85);
  }
  if(t>=z.returnStart && t<z.home) {
    const angle=Math.atan2(aim.origin.y-55-(aim.target.y-13),aim.origin.x-aim.target.x);
    ring(0,ball,49,angle,.72);
  }
  if(t>=z.home) {
    const p=zhugeProgress(t,z.home,z.end);
    const foot={x:aim.origin.x,y:aim.origin.y-(p<.55?(1-p/.55)*14:0)};
    body('south',p<.55?0:1,foot);
    if(p<.30)ring(0,{x:foot.x,y:foot.y-47},84,0,(1-p/.30)*.7);
    return {foot,visibleBody:true};
  }
  return {foot:ball,visibleBody:false};
}
