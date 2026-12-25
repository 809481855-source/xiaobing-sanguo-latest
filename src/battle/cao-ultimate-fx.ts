import bank from '../../assets/battle/vfx/ultimate-cao.json' with { type: 'json' };
import { CAO_ULTIMATE, caoWavePoint, caoWeaponSocket } from './combat/cao-cao-ultimate.ts';
import type { CaoAim, CaoWaveVisual } from './combat/cao-cao-ultimate.ts';
import type { Impact, Pos } from './combat/model.ts';

const C = CAO_ULTIMATE;
const [ax, ay] = bank.artAnchor;
const ease = (p: number) => { const q=Math.max(0,Math.min(1,p)); return q*q*(3-2*q); };
type CellName = keyof typeof bank.clips;
function clip(ctx: CanvasRenderingContext2D, a: CanvasImageSource, name: CellName, frame: number,
  x: number, y: number, w: number, h: number, anchorX = .5, anchorY = .5) {
  const points=bank.clips[name];
  const [sx,sy,sw,sh]=points[Math.min(frame,points.length-1)];
  ctx.drawImage(a,sx,sy,sw,sh,x-anchorX*w,y-anchorY*h,w,h);
}

/** Full rotated authored footprint, including the long trailing end, in world units. */
export function caoWaveVisible(w: CaoWaveVisual, time: number, min: Pos, max: Pos) {
  if (time<w.startedAt) return false;
  const p=caoWavePoint(w,time);
  const x0=-ax*C.width,x1=(1-ax)*C.width,y0=-ay*C.height,y1=(1-ay)*C.height;
  const cx=p.x+(x0+x1)*.5*w.dirX-(y0+y1)*.5*w.dirY;
  const cy=p.y+(x0+x1)*.5*w.dirY+(y0+y1)*.5*w.dirX;
  const rx=.5*(C.width*Math.abs(w.dirX)+C.height*Math.abs(w.dirY));
  const ry=.5*(C.width*Math.abs(w.dirY)+C.height*Math.abs(w.dirX));
  return cx+rx>=min.x&&cx-rx<=max.x&&cy+ry>=min.y&&cy-ry<=max.y;
}

export function drawCaoCharge(ctx: CanvasRenderingContext2D, a: CanvasImageSource, foot: Pos, focus: CaoAim, progress: number) {
  const at=caoWeaponSocket(foot,focus.facing,false), p=ease(progress);
  ctx.save();
  ctx.translate(at.x,at.y);
  ctx.rotate(Math.atan2(focus.dirY,focus.dirX)*.12);
  ctx.globalAlpha=(.37+.60*p)*(.88+.12*Math.cos(progress*22));
  clip(ctx,a,'charge',0,0,0,43+44*p,114+62*p,.49,.65);
  ctx.restore();
}

export function drawCaoWave(ctx: CanvasRenderingContext2D,a: CanvasImageSource,w: CaoWaveVisual,time: number) {
  const age=Math.max(0,time-w.startedAt), p=caoWavePoint(w,time), rotation=Math.atan2(w.dirY,w.dirX);
  ctx.save();
  ctx.translate(p.x,p.y);
  ctx.rotate(rotation);
  // Grow from the weapon socket instead of revealing a full-sized blade behind it.
  // The offset starts with the tail on the socket and converges to the original
  // flight anchor; this is presentation only and never changes the hit path.
  const growth=ease(age/.18), scale=.24+.76*growth;
  const offset=ax*C.width*scale*(1-growth);
  ctx.translate(offset,0);
  clip(ctx,a,'blade',0,0,0,C.width*scale,C.height*scale,ax,ay);
  const n=bank.clips.electric.length, phase=Math.floor(age*23)%(2*n-2), cel=phase<n?phase:2*n-2-phase;
  ctx.globalAlpha=.76;
  clip(ctx,a,'electric',cel,0,0,C.width*scale,C.height*scale,ax,ay);
  ctx.restore();
  if(age<C.muzzleTime){
    ctx.save(); ctx.translate(w.origin.x,w.origin.y);ctx.rotate(rotation);
    ctx.globalAlpha=1-ease(age/C.muzzleTime);
    clip(ctx,a,'muzzle',0,0,0,106+23*age/C.muzzleTime,105,.49,.54);
    ctx.restore();
  }
}

export function drawCaoContact(ctx: CanvasRenderingContext2D,a: CanvasImageSource,hit: Impact,time: number) {
  const q=(time-hit.at)/.18;
  if(q<0||q>=1)return;
  ctx.save();ctx.globalAlpha=1-ease(q);
  ctx.translate(hit.x,hit.y);
  if(hit.direction)ctx.rotate(Math.atan2(hit.direction.dirY,hit.direction.dirX));
  clip(ctx,a,'impact',0,0,0,39+29*q,40+20*q);
  ctx.restore();
}