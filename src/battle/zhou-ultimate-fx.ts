import bank from '../../assets/battle/vfx/ultimate-zhou.json' with { type:'json' };
import { ZHOU_ULTIMATE as z } from './combat/zhou-yu-ultimate.ts';
import type { ZhouAim, ZhouStrike } from './combat/zhou-yu-ultimate.ts';
import type { Pos } from './combat/model.ts';

const range=(p:number)=>Math.max(0,Math.min(1,p));
const smooth=(p:number)=>{p=range(p);return p*p*(3-2*p);};
type Clip=keyof typeof bank.clips;
function draw(ctx:CanvasRenderingContext2D,a:CanvasImageSource,clip:Clip,phase:number,p:Pos,w:number,h:number,ax=.5,ay=.5){
  const c=bank.clips[clip];const [sx,sy,sw,sh]=c[Math.max(0,Math.min(c.length-1,Math.floor(phase)))];
  ctx.drawImage(a,sx,sy,sw,sh,p.x-w*ax,p.y-h*ay,w,h);
}
const delta=(a:ZhouAim)=>({distance:Math.hypot(a.target.x-a.origin.x,a.target.y-a.origin.y),angle:Math.atan2(a.target.y-a.origin.y,a.target.x-a.origin.x)});

export function drawZhouAim(ctx:CanvasRenderingContext2D,a:CanvasImageSource,aim:ZhouAim,age:number){
  const q=range(age/z.charge), {distance,angle}=delta(aim);
  if(distance>1){
    ctx.save(); ctx.translate(aim.origin.x,aim.origin.y);ctx.rotate(angle);
    ctx.globalAlpha=.76+q*.24;
    draw(ctx,a,'aim',q*3.99,{x:0,y:0},distance,Math.min(34,13+distance*.027),0,.5);
    ctx.restore();
  }
  ctx.save();ctx.globalAlpha=smooth(q*5);
  draw(ctx,a,'orb',q*4.99,aim.origin,52+18*q,52+18*q);
  ctx.globalAlpha=smooth((q-.18)*3)*.96;
  draw(ctx,a,'marker',range((q-.2)*1.25)*3.99,aim.target,z.radius*2.30,z.radius*2.23,.5,.50);
  ctx.restore();
}

export function drawZhouStrike(ctx:CanvasRenderingContext2D,a:CanvasImageSource,s:Readonly<ZhouStrike>,t:number){
  const age=t-s.launchAt, since=t-s.impactAt, {distance,angle}=delta(s);
  const p=s.resolved?1:smooth(age/(s.impactAt-s.launchAt));
  if(!s.resolved){
    ctx.save();ctx.globalAlpha=.91;
    draw(ctx,a,'marker',3,s.target,z.radius*2.30,z.radius*2.23,.5,.50);
    ctx.restore();
  }
  if((!s.resolved||since<.16)&&distance>1){
    const height=42+Math.min(distance*.078,56);
    ctx.save();ctx.translate(s.origin.x,s.origin.y);ctx.rotate(angle);
    ctx.globalAlpha=s.resolved?1-smooth(since/.16):1;
    ctx.beginPath();ctx.rect(-1,-height,Math.max(1,distance*p),height*2);ctx.clip();
    draw(ctx,a,'beam',range(age/.38)*4.99,{x:0,y:0},distance,height,0,.50);
    ctx.restore();
  }
  if(!s.resolved){
    // The actual authored red core travels with the beam's visible head and bridges into the blast.
    const head={x:s.origin.x+(s.target.x-s.origin.x)*p,y:s.origin.y+(s.target.y-s.origin.y)*p};
    ctx.save();ctx.globalAlpha=smooth(age/.075)*.94;
    draw(ctx,a,'orb',Math.min(4,age*20),head,59,59);
    ctx.restore();
  }
  if(!s.resolved||since<.12){
    const flash=1-smooth(age/.19), tail=s.resolved?.28*(1-smooth(since/.12)):.29;
    ctx.save();ctx.globalAlpha=Math.max(flash,tail);
    const span=53+37*flash;
    draw(ctx,a,'muzzle',range(age/.19)*3.99,s.origin,span,span);
    ctx.restore();
  }
  if(s.resolved){
    const q=range(Math.max(0,since)/z.afterglow);
    ctx.save();ctx.globalAlpha=1-smooth((q-.51)/.49);
    // The newly generated transparent source's shell covers about 56% of its full crop.
    const spread=.53+.47*smooth(since/.14);
    draw(ctx,a,'blast',q*9.99,s.target,z.radius*3.56*spread,z.radius*3.52*spread,.49,.49);
    ctx.restore();
  }
}
