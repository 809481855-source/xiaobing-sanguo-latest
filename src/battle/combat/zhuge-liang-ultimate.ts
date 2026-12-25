import { canAutoTarget } from './auto-target.ts';
import { ARENA } from './config.ts';
import type { CombatBoard, Damage, HeroSkillInterceptor, Pos, Soldier } from './model.ts';

/** Seconds from activation. The opening flash is purely visual; damage is synchronized with impact. */
export const ZHUGE_ULTIMATE = { hitsToReady: 8, riseEnd: .60, flash: .88, lightning: 1.02, transform: 1.47,
  impact: 1.80, returnStart: 2.13, home: 2.53, end: 2.91, radius: 128, damage: 130 } as const;
export type ZhugeAim = { origin: Pos; air: Pos; target: Pos; impacted?: boolean };
const mix = (a: number, b: number, p: number) => a + (b-a)*p;
const between = (a: Pos, b: Pos, p: number): Pos => ({ x: mix(a.x,b.x,p), y: mix(a.y,b.y,p) });
export const zhugeProgress = (t: number, a: number, b: number) => Math.min(1,Math.max(0,(t-a)/(b-a)));
const clamp = (x: number, lo: number, hi: number) => Math.min(hi,Math.max(lo,x));
const smooth = (p: number) => p*p*(3-2*p);
const eligible = (u: Soldier, arena: typeof ARENA) => u.hp > 0 && !u.airborne && u.x >= arena.left && u.x <= arena.right && u.y >= arena.top && u.y <= arena.bottom;

export function aimZhugeUltimate(board: CombatBoard, unit: Soldier, arena = ARENA): ZhugeAim {
  const origin = { x:unit.x,y:unit.y };
  const air = { x: (arena.left+arena.right)/2, y:(arena.top+arena.bottom)/2+28 };
  const enemies = board.teams.enemy.filter(u => canAutoTarget(u) && eligible(u,arena));
  // Count overlapping collider disks; stable distance + id tie-break keeps the selected cluster reproducible.
  let best: Soldier|undefined, score = -1, distance = Infinity;
  for (const u of enemies) {
    const nearby = enemies.reduce((count,v)=>count+(Math.hypot(v.x-u.x,v.y-u.y)<=ZHUGE_ULTIMATE.radius+v.radius ? 1 : 0),0);
    const d = Math.hypot(u.x-air.x,u.y-air.y);
    if (nearby > score || (nearby === score && (d < distance || (d === distance && u.id < best!.id)))) { best=u; score=nearby; distance=d; }
  }
  const target = best ? { x:best.x,y:best.y } : { x:clamp(air.x,arena.left,arena.right),y:clamp(air.y-155,arena.top,arena.bottom) };
  return { origin, air, target };
}

export function zhugeFoot(a: ZhugeAim, t: number): Pos {
  const z = ZHUGE_ULTIMATE;
  if(t<z.riseEnd) {
    const p=smooth(zhugeProgress(t,.14,z.riseEnd));
    const pt=between(a.origin,a.air,p);
    return {x:pt.x,y:pt.y-58*p};
  }
  return {x:a.air.x,y:a.air.y-58};
}
export function zhugeOrb(a: ZhugeAim, t: number): Pos {
  const z = ZHUGE_ULTIMATE;
  const foot = zhugeFoot(a,t), hover = { x:foot.x,y:foot.y-43 }, hit = {x:a.target.x,y:a.target.y-13}, home = {x:a.origin.x,y:a.origin.y-55};
  if(t<z.transform) return hover;
  if(t<z.impact) return between(hover,hit,zhugeProgress(t,z.transform,z.impact)**1.45);
  if(t<z.returnStart) return hit;
  return between(hit,home,smooth(zhugeProgress(t,z.returnStart,z.home)));
}

export function updateZhugeUltimate(board: CombatBoard, unit: Soldier, a: ZhugeAim, startedAt: number,
  time: number, arena: typeof ARENA, intercept?: HeroSkillInterceptor): { active:boolean; damage?: Damage[] } {
  const t = time-startedAt+1e-8, z = ZHUGE_ULTIMATE;
  const k=unit.knockback;
  if (!unit.hp || t >= z.end || (k && (k.lift??0)>0 && time<k.at+(k.duration??0)-1e-8)) return {active:false};
  if (!a.impacted && intercept?.(unit.team,zhugeOrb(a,Math.min(t,z.impact)))) return {active:false};
  if(t<z.impact || a.impacted) return {active:true};
  a.impacted=true;
  // Damage is tied to the visible detonation center; no extra damage while travelling or returning.
  const damage = board.teams.enemy.filter(u=>eligible(u,arena) && Math.hypot(u.x-a.target.x,u.y-a.target.y)<=z.radius+u.radius)
    .map((target):Damage=>({target,team:unit.team,kind:'wave',amount:z.damage,style:'thunder',zhugeUltimate:true}));
  return {active:true,damage};
}
