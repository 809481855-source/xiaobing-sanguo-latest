import { canAutoTarget } from './auto-target.ts';
import { ATTACK_DIRECTIONS, facingToward } from '../directional-actor.ts';
import { GENERAL_SCALE, heroAtlasRenderScale } from '../hero-attack-atlas.ts';
import { ARENA } from './config.ts';
import type { CombatBoard, Damage, HeroSkillInterceptor, Pos, Soldier } from './model.ts';
import { towerThreats } from './tower-defense.ts';

export const ZHOU_ULTIMATE = { hitsToReady:8, charge:1.30, radius:172, damage:145, maxTravel:.43, minTravel:.19,
  speed:1750, afterglow:.88, recovery:.29 } as const;
export type ZhouFacing = typeof ATTACK_DIRECTIONS[number];
export type ZhouAim = Readonly<{ origin:Pos; target:Pos; facing: ZhouFacing }>;
export type ZhouStrike = ZhouAim & { sourceHeroId:string; launchAt:number; impactAt:number; resolved:boolean };
// Exact column-2 sword points, in N/NE/E/SE/S/SW/W/NW order, relative to the official foot anchor.
const swordTips = [[39,-80],[57,-88],[55,-25],[42,-12],[15,-17],[-65,-8],[-68,-30],[-62,-92]] as const;
const scale = GENERAL_SCALE*heroAtlasRenderScale('hero-zhou-yu');
const eps=1e-8;
const clamp=(n:number,min:number,max:number)=>Math.max(min,Math.min(max,n));
const eligible=(u:Soldier,arena:typeof ARENA)=>u.hp>0&&!u.airborne&&u.x>=arena.left&&u.x<=arena.right&&u.y>=arena.top&&u.y<=arena.bottom;

export function zhouSwordTip(unit:Pos, facing:ZhouFacing):Pos {
  const [x,y]=swordTips[ATTACK_DIRECTIONS.indexOf(facing)];
  return {x:unit.x+x*scale,y:unit.y+y*scale};
}

/** Lock a world point, not a moving target reference. Protect the cart before choosing a troop cluster. */
export function aimZhouUltimate(board:CombatBoard, unit:Soldier, arena=ARENA):ZhouAim {
  const ground=board.teams.enemy.filter(u=>canAutoTarget(u)&&eligible(u,arena));
  const threats=towerThreats(board,unit.team,arena).filter(u=>eligible(u,arena));
  const troops=ground.filter(u=>!u.hero);
  const candidates=threats.length?threats:troops.length?troops:ground;
  let best:Soldier|undefined,score=-1,distance=Infinity;
  for(const u of candidates){
    const hits=ground.reduce((sum,v)=>sum+(Math.hypot(v.x-u.x,v.y-u.y)<=ZHOU_ULTIMATE.radius+v.radius?1:0),0);
    const d=(u.x-unit.x)**2+(u.y-unit.y)**2;
    if(hits>score||(hits===score&&(d<distance||(d===distance&&u.id<best!.id)))){best=u;score=hits;distance=d;}
  }
  const target={x:clamp(best?.x??unit.x+(unit.aimX||0)*265,arena.left,arena.right),
    y:clamp(best?.y??unit.y+(Math.hypot(unit.aimX,unit.aimY)>eps?unit.aimY:-1)*265,arena.top,arena.bottom)};
  const dir=facingToward(unit,target), facing=dir==='idle'?'north':dir;
  return {origin:zhouSwordTip(unit,facing),target,facing};
}

export function launchZhouUltimate(unit:Soldier,aim:ZhouAim,time:number):ZhouStrike {
  const z=ZHOU_ULTIMATE, distance=Math.hypot(aim.target.x-aim.origin.x,aim.target.y-aim.origin.y);
  return {...aim,sourceHeroId:unit.id,launchAt:time,impactAt:time+clamp(distance/z.speed,z.minTravel,z.maxTravel),resolved:false};
}
export function zhouStrikePoint(s:ZhouStrike,time:number):Pos {
  const p=clamp((time-s.launchAt)/(s.impactAt-s.launchAt),0,1);
  return {x:s.origin.x+(s.target.x-s.origin.x)*p,y:s.origin.y+(s.target.y-s.origin.y)*p};
}

export function advanceZhouUltimates(board:CombatBoard,strikes:ZhouStrike[],arena:typeof ARENA,time:number,intercept?:HeroSkillInterceptor):Damage[] {
  const hits:Damage[]=[];
  for(let i=strikes.length-1;i>=0;i--){
    const s=strikes[i];
    if(s.resolved){if(time>=s.impactAt+ZHOU_ULTIMATE.afterglow-eps)strikes.splice(i,1);continue;}
    if(intercept?.('ally',zhouStrikePoint(s,time))){strikes.splice(i,1);continue;}
    if(time+eps<s.impactAt)continue;
    s.resolved=true;
    for(const target of board.teams.enemy)if(eligible(target,arena)&&Math.hypot(target.x-s.target.x,target.y-s.target.y)<=ZHOU_ULTIMATE.radius+target.radius){
      hits.push({target,team:'ally',amount:ZHOU_ULTIMATE.damage,kind:'wave',style:'flame',zhouUltimate:true});
    }
  }
  return hits;
}
