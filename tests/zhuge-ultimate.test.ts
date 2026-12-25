import assert from 'node:assert/strict';
import test from 'node:test';
import { GENERAL_SLOTS } from '../src/battle/catalog.ts';
import { drawField } from '../src/battle/field.ts';
import { battleLayout } from '../src/battle/layout.ts';
import { CombatSimulation } from '../src/battle/combat/simulation.ts';
import { createBattleFormation } from '../src/battle/combat/formation.ts';
import { ZHUGE_ULTIMATE as z, zhugeOrb } from '../src/battle/combat/zhuge-liang-ultimate.ts';
import type { Damage, SoldierSpawn } from '../src/battle/combat/model.ts';
import { ChallengeCombat } from '../src/challenge/combat.ts';

const home=GENERAL_SLOTS.find(slot=>slot.id==='ally-general-2')!;
const hero={...home,hero:'hero-zhuge-liang',team:'ally',troop:'archer'} as const;
const cao={...GENERAL_SLOTS.find(slot=>slot.id==='ally-general-3')!,hero:'hero-cao-cao',team:'ally',troop:'cavalry'} as const;
const make=(id:string,x:number,y:number):SoldierSpawn=>({id,x,y,team:'enemy',troop:'guard',anchored:true,maxHp:800});
const foes=[make('center',450,656),make('neighbor',519,695),make('other',412,709),make('outside',605,495),
  {...make('air',472,663),airborne:true},{...make('friend',450,685),team:'ally' as const}];
const bases=createBattleFormation(()=>.5).carts;
const carts={ally:{...bases.ally,cannon:undefined},enemy:{...bases.enemy,cannon:undefined}};
class Versus extends CombatSimulation {
  queue: Damage[]=[];
  block=false;
  constructor(){super({soldiers:[hero,cao,...foes],carts},()=>.5);}
  protected override appendModeDamage(damage:Damage[]){damage.push(...this.queue.splice(0));}
  protected override heroSkillInterception(){return this.block ? (_team:unknown,p:{y:number})=>p.y<900 : undefined;}
}
class Challenge extends ChallengeCombat {
  constructor(){
    super([],()=>.5);
    assert(this.roster.recruitGeneral(hero,hero.hero,hero.troop,0));
    for(const unit of foes)this.roster.spawnRecruit(unit,0,undefined,{moveSpeed:0,maxHp:800,airborne:unit.airborne});
    this.commanders!.ally.nextWaveAt=Infinity;
    this.carts.ally.cannon!.readyAt=Infinity;
  }
  protected override beforeAttacks(){}
}
function initialized(sim:Versus|Challenge){
  for(const u of sim.soldiers)u.readyAt=Infinity;
  for(let n=0;n<45;n++)sim.step();
  const u=sim.soldiers.find(u=>u.hero===hero.hero)!;
  u.heroUltimate!.hits=z.hitsToReady;
  return u;
}
function stepTo(sim:Versus|Challenge,time:number){while(sim.elapsed+1e-8<time && !sim.result)sim.step();}
for(const mode of ['versus','challenge'] as const)test(`${mode}: Zhuge airborne pop is harmless, exact impact damage, return to original slot`,()=>{
  const sim=mode==='versus'?new Versus():new Challenge(); const u=initialized(sim);
  const hp=()=>foes.map(f=>sim.soldiers.find(a=>a.x===f.x && a.y===f.y)?.hp);
  const start=sim.elapsed;
  assert(sim.actHeroUltimate(u.id));
  const aim=u.heroUltimate!.cast!.zhuge!;
  assert.deepEqual(aim.origin,{x:home.x,y:home.y});
  stepTo(sim,start+z.impact-1/60); assert.deepEqual(hp(),[800,800,800,800,800,800]);
  assert.equal(aim.impacted,undefined); sim.step();
  assert.deepEqual(hp(),[670,670,670,800,800,800]);
  assert.equal(sim.impacts.filter(h=>h.zhugeUltimate).length,3);
  for(const h of sim.impacts.filter(h=>h.zhugeUltimate))assert.ok(Math.abs(h.at-(start+z.impact))<1e-8);
  stepTo(sim,start+z.home+1e-6);
  assert.deepEqual(zhugeOrb(aim,z.home),{x:home.x,y:home.y-55});
  assert.equal(u.heroUltimate?.cast?.zhuge,aim);assert.equal(sim.actHeroUltimate(u.id),false);
  stepTo(sim,start+z.end+1/60);assert(!u.heroUltimate?.cast);
  assert.deepEqual({x:u.x,y:u.y},{x:home.x,y:home.y});assert.deepEqual(hp(),[670,670,670,800,800,800]);
  assert.equal(u.heroUltimate?.hits,0);assert.equal(sim.carts.enemy?.hp,sim.carts.enemy?.maxHp);
});

test('Zhuge loses the pending strike on death, knock-up or Rift capture; no loaned airborne unit or residual mask',()=>{
  for(const interrupter of ['death','lift','rift'] as const){
    const sim=new Versus(), u=initialized(sim), start=sim.elapsed;
    assert(sim.actHeroUltimate(u.id));stepTo(sim,start+1.2);
    if(interrupter==='rift')sim.block=true;
    else sim.queue.push({target:u,kind:'wave',amount:interrupter==='death'?u.hp:1,team:'enemy',knockup:true,knockback:{dirX:0,dirY:-1}});
    sim.step();assert(!u.heroUltimate?.cast);
    assert.equal(maskCount(sim),0);
    stepTo(sim,start+2.5);assert.equal(sim.impacts.filter(h=>h.zhugeUltimate).length,0);
    assert(!u.airborne);
  }
});
function maskCount(sim: Versus){
  let count=0;
  const ctx=new Proxy({fillStyle:'',globalAlpha:1,fillRect(){if(this.fillStyle==='#000' && this.globalAlpha===.6)count++;}},
    {get:(o,k)=>Reflect.get(o,k)??(()=>{})}) as unknown as CanvasRenderingContext2D;
  const fake={} as CanvasImageSource, view={width:390,height:844,dpr:2};
  drawField(ctx,{heroUltimates:{cao:fake,zhuge:fake}},{combat:sim,elapsed:sim.elapsed,debrisTime:sim.elapsed,phase:'running',compactEffects:true},battleLayout(view),view);
  return count;
}

test('Cao and Zhuge share one 60% mask; ending one does not clear the other, scene result clears immediately',()=>{
  const sim=new Versus(), u=initialized(sim), c=sim.soldiers.find(v=>v.hero===cao.hero)!;
  c.heroUltimate!.hits=c.heroUltimate!.required;
  assert.equal(maskCount(sim),0);assert(sim.actHeroUltimate(c.id));assert(sim.actHeroUltimate(u.id));assert.equal(maskCount(sim),1);
  c.heroUltimate!.cast=undefined;
  assert.equal(maskCount(sim),1);
  sim.result='won';assert.equal(maskCount(sim),0);
});
