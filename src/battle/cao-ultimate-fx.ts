import bank from '../../assets/battle/vfx/ultimate-cao.json' with { type: 'json' };
import { CAO_ULTIMATE, caoWavePoint, caoWeaponSocket } from './combat/cao-cao-ultimate.ts';
import { ATTACK_DIRECTIONS } from './directional-actor.ts';
import { GENERAL_SCALE, heroAtlasRenderScale } from './hero-attack-atlas.ts';
import type { CaoAim, CaoWaveVisual } from './combat/cao-cao-ultimate.ts';
import type { Impact, Pos } from './combat/model.ts';

const C = CAO_ULTIMATE;
const [ax, ay] = bank.artAnchor;
const ease = (p: number) => { const q=Math.max(0,Math.min(1,p)); return q*q*(3-2*q); };
// Per-battle visual-only mask envelope; uses combat time, so pause freezes it.
const maskStates = new WeakMap<object, { at: number; alpha: number }>();
export function caoUltimateMaskAlpha(key: object, time: number, castStarts: readonly number[], wavesVisible: boolean, ended = false): number {
  if (ended) { maskStates.delete(key); return 0; }
  if (castStarts.length || wavesVisible) {
    const alpha=wavesVisible ? .6 : .6*Math.max(...castStarts.map(start=>ease((time-start)/.20)));
    maskStates.set(key,{at:time,alpha}); return alpha;
  }
  const prev=maskStates.get(key);
  if (!prev || time < prev.at) { maskStates.delete(key); return 0; }
  const alpha=prev.alpha*(1-ease((time-prev.at)/.20));
  if (alpha <= 0) maskStates.delete(key);
  return alpha;
}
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

// Measured sword-tip offsets from the eight existing column-1 atlas cells,
// relative to their shared foot pivot. The final release keeps its combat socket.
export const CAO_CHARGE_TIPS = [[54,12],[-17,-2],[-47,-19],[-47,-6],[-57,-21],[-58,-27],[-38,-50],[-58,-5]] as const;
export function caoWindupColumn(age: number): 0 | 1 | 2 {
  return age < .14 ? 0 : age < .78 ? 1 : 2;
}
export function caoChargeTip(foot: Pos, facing: CaoAim['facing'], age: number): Pos {
  if (caoWindupColumn(age) === 2) return caoWeaponSocket(foot, facing, true);
  const [x,y] = CAO_CHARGE_TIPS[ATTACK_DIRECTIONS.indexOf(facing)];
  const scale = GENERAL_SCALE * heroAtlasRenderScale('hero-cao-cao');
  return {x:foot.x+x*scale, y:foot.y+y*scale};
}
export function drawCaoCharge(ctx: CanvasRenderingContext2D, a: CanvasImageSource, foot: Pos, focus: CaoAim, progress: number) {
  const age = Math.max(0, progress) * C.charge, p=ease(progress);
  const at=caoChargeTip(foot,focus.facing,age);
  // The supplied windup and release poses have different sword positions. Fade
  // the glint around the cut rather than making it jump through the hero.
  const hold=age < .78 ? ease((age-.14)/.12)*(1-ease((age-.70)/.08)) : ease((age-.78)/.08);
  ctx.save(); ctx.translate(at.x,at.y);
  ctx.globalAlpha=hold*(.35+.45*p);
  clip(ctx,a,'muzzle',0,0,0,18+12*p,18+12*p,.49,.54);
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
  const growth=ease(age/.18), scale=.12+.88*growth;
  const distance=Math.max(0, age)*C.speed;
  const offset=Math.max(0,ax*C.width*scale-distance);
  ctx.translate(offset,0);
  const fade=ease((age+.025)/.07);
  ctx.globalAlpha=fade;
  clip(ctx,a,'blade',0,0,0,C.width*scale,C.height*scale,ax,ay);
  const n=bank.clips.electric.length, phase=Math.floor(age*23)%(2*n-2), cel=phase<n?phase:2*n-2-phase;
  ctx.globalAlpha=.76*fade;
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