import { canAutoTarget } from './auto-target.ts';
import { DESIGN } from '../catalog.ts';
import { ATTACK_DIRECTIONS, facingToward } from '../directional-actor.ts';
import { GENERAL_SCALE, heroAtlasRenderScale } from '../hero-attack-atlas.ts';
import { ARENA } from './config.ts';
import type { CombatBoard, Damage, Direction, Pos, Soldier } from './model.ts';
import { towerThreats } from './tower-defense.ts';

export const CAO_ULTIMATE = { hitsToReady: 8, charge: .92, recovery: .33, speed: 1280, width: 620, height: 352,
  halfHitWidth: 158, damage: 120, muzzleTime: .17 } as const;
export type CaoFacing = typeof ATTACK_DIRECTIONS[number];
export type CaoAim = Direction & { facing: CaoFacing; target?: Pos };
export type CaoWaveVisual = Direction & Readonly<{ origin: Pos; facing: CaoFacing; startedAt: number; sourceHeroId: string }>;
export type CaoWave = CaoWaveVisual & { through: number; hit: Set<string> };
const releaseTips = [[57,-122],[64,-105],[56,-106],[51,-88],[-37,-114],[-62,-109],[-64,-103],[-59,-113]] as const;
const EPS = 1e-8;

function eligible(u: Soldier, arena: typeof ARENA) {
  return u.team === 'enemy' && u.hp > 0 && !u.airborne && u.x >= arena.left && u.x <= arena.right && u.y >= arena.top && u.y <= arena.bottom;
}

export function aimCaoUltimate(board: CombatBoard, unit: Soldier, arena = ARENA): CaoAim {
  const troops = board.teams.enemy.filter(u => canAutoTarget(u) && eligible(u, arena));
  const threat = towerThreats(board, unit.team, arena).find(u => eligible(u, arena));
  const priority = (u: Soldier) => u.targetId === board.carts.ally?.id && u.targetId !== undefined && u.swingAt !== undefined ? -1 : u.hero ? 1 : 0;
  const d2 = (u: Soldier) => (u.x-unit.x)**2+(u.y-unit.y)**2;
  const target = threat ?? troops.reduce<Soldier|undefined>((best,u) => !best || priority(u)<priority(best) ||
    (priority(u)===priority(best)&&(d2(u)<d2(best)||(d2(u)===d2(best)&&u.id<best.id))) ? u : best, undefined);
  const dx = target ? target.x-unit.x : unit.aimX, dy = target ? target.y-unit.y : unit.aimY;
  const n = Math.hypot(dx,dy);
  const dirX = n>EPS ? dx/n : 0, dirY = n>EPS ? dy/n : -1;
  const facing = facingToward({ x:0,y:0 },{x:dirX,y:dirY});
  return { dirX,dirY,facing:facing==='idle'?'north':facing,...(target && {target:{ x:target.x,y:target.y }}) };
}

/** In existing atlas coordinates, the weapon points vary per direction, including the south-facing sword. */
export function caoWeaponSocket(foot: Pos, facing: CaoFacing, releasing: boolean): Pos {
  const [x,y]=releaseTips[ATTACK_DIRECTIONS.indexOf(facing)];
  const scale=GENERAL_SCALE*heroAtlasRenderScale('hero-cao-cao')*(releasing?1:.69);
  return { x:foot.x+x*scale, y:foot.y+y*scale-(releasing?0:14) };
}

export function caoHardControlled(unit: Soldier, time: number) {
  const k=unit.knockback;
  return !!k && (k.lift ?? 0)>0 && time < k.at+(k.duration ?? 0)-EPS;
}

export function makeCaoWave(unit: Soldier, aim: CaoAim, time: number): CaoWave {
  const origin=caoWeaponSocket(unit,aim.facing,true);
  const dx=(aim.target?.x ?? origin.x)-origin.x, dy=(aim.target?.y ?? origin.y)-origin.y;
  const len=Math.hypot(dx,dy);
  const forward=len>EPS && dx*aim.dirX+dy*aim.dirY>EPS;
  return { origin, dirX:forward?dx/len:aim.dirX, dirY:forward?dy/len:aim.dirY, facing:aim.facing,
    sourceHeroId:unit.id, startedAt:time, through:0, hit:new Set() };
}

export function caoWavePoint(w: CaoWaveVisual, time: number): Pos {
  const dist=Math.max(0,time-w.startedAt)*CAO_ULTIMATE.speed;
  return {x:w.origin.x+w.dirX*dist,y:w.origin.y+w.dirY*dist};
}

/** The combat world is fixed; allow the presentation to travel into letterboxing without affecting damage. */
export function caoWaveMaxLife() { return (Math.hypot(DESIGN.width,DESIGN.height)+CAO_ULTIMATE.width+1300)/CAO_ULTIMATE.speed; }

/** Exact swept rectangular front with circular target body; the long trail and branching sparks are cosmetic. */
export function caoSweptHit(w: CaoWaveVisual, start: number, end: number, body: Pos & {radius:number}) {
  const x=body.x-w.origin.x,y=body.y-w.origin.y;
  const along=x*w.dirX+y*w.dirY;
  const side=Math.max(0,Math.abs(y*w.dirX-x*w.dirY)-CAO_ULTIMATE.halfHitWidth);
  if (side>body.radius) return false;
  const pad=Math.sqrt(Math.max(0,body.radius**2-side**2));
  return along+pad>=start-EPS && along-pad<=end+EPS;
}

export function advanceCaoWaves(board: CombatBoard, waves: CaoWave[], arena: typeof ARENA, time: number): Damage[] {
  const damage: Damage[]=[];
  for(let i=waves.length-1;i>=0;i--) {
    const w=waves[i], age=time-w.startedAt;
    if(age>=caoWaveMaxLife()){waves.splice(i,1);continue;}
    const end=Math.max(0,age)*CAO_ULTIMATE.speed;
    // Beyond this bound no enemy center in the arena can be touched, but the finished art still leaves the viewport.
    const last=Math.max(...[arena.left,arena.right].flatMap(x=>[arena.top,arena.bottom].map(y=>(x-w.origin.x)*w.dirX+(y-w.origin.y)*w.dirY)));
    if(w.through<=last+128) for(const target of board.teams.enemy) {
      if(w.hit.has(target.id)||!eligible(target,arena)||!caoSweptHit(w,w.through,end,target)) continue;
      w.hit.add(target.id);
      damage.push({target,kind:'wave',team:'ally',amount:CAO_ULTIMATE.damage,sourceHeroId:w.sourceHeroId,
        direction:{dirX:w.dirX,dirY:w.dirY},style:'iron',caoUltimate:true});
    }
    w.through=end;
  }
  return damage;
}