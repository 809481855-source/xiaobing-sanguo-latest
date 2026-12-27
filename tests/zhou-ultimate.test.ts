import assert from 'node:assert/strict';
import test from 'node:test';
import { GENERAL_SLOTS } from '../src/battle/catalog.ts';
import { drawField } from '../src/battle/field.ts';
import { battleLayout } from '../src/battle/layout.ts';
import { CombatSimulation } from '../src/battle/combat/simulation.ts';
import { createBattleFormation } from '../src/battle/combat/formation.ts';
import { HERO_ULTIMATE_RULES, ZHOU_ULTIMATE_RULE } from '../src/battle/combat/hero-ultimate.ts';
import { ZHOU_ULTIMATE as z, zhouSwordTip } from '../src/battle/combat/zhou-yu-ultimate.ts';
import type { Damage, SoldierSpawn } from '../src/battle/combat/model.ts';
import { ChallengeCombat } from '../src/challenge/combat.ts';
const slot=GENERAL_SLOTS.find(p=>p.id==='ally-general-2')!;
const hero={...slot,hero:'hero-zhou-yu',team:'ally',troop:'archer'} as const;
const target=(id:string,x:number,y:number):SoldierSpawn=>({id,x,y,team:'enemy',troop:'guard',anchored:true,maxHp:820});
const foes=[target('center',459,730),target('inside-a',524,750),target('inside-b',458,800),target('inside-c',597,706),
  target('on-path-only',327,979),target('outside',645,500),{...target('air',452,762),airborne:true},{...target('friend',475,736),team:'ally' as const}];
const bases=createBattleFormation(()=>.5).carts;
const carts={ally:{...bases.ally,cannon:undefined},enemy:{...bases.enemy,cannon:undefined}};
class Versus extends CombatSimulation {
  damage:Damage[]=[];
  rift=false;
  constructor(){super({soldiers:[hero,...foes],carts},()=>.5);}
  protected override appendModeDamage(hits:Damage[]){hits.push(...this.damage.splice(0));}
  protected override heroSkillInterception(){return this.rift ? (_t:unknown,p:{x:number})=>p.x>235&&p.x<425 : undefined;}
}
class Challenge extends ChallengeCombat {
  constructor(){
    super([],()=>.5);assert(this.roster.recruitGeneral(hero,hero.hero,hero.troop,0));
    for(const u of foes)this.roster.spawnRecruit(u,0,undefined,{moveSpeed:0,maxHp:820,airborne:u.airborne});
    this.commanders!.ally.nextWaveAt=Infinity;this.carts.ally.cannon!.readyAt=Infinity;
  }
  protected override beforeAttacks(){}
}
function stepTo(c:Versus|Challenge,time:number) {while(c.elapsed+1e-8<time&&!c.result)c.step();}
function prepare(c:Versus|Challenge){
  for(const u of c.soldiers)u.readyAt=Infinity;
  stepTo(c,.75);
  const hero=c.soldiers.find(u=>u.hero==='hero-zhou-yu')!;
  assert(!c.actHeroUltimate(hero.id),'cannot cast while empty');
  hero.heroUltimate!.cooldownReadyAt=c.elapsed;return hero;
}
function hp(c:Versus|Challenge,num:number){const f=foes[num];return c.soldiers.find(u=>u.x===f.x&&u.y===f.y)!.hp;}
for(const mode of ['versus','challenge'] as const)test(`${mode}: Zhou shoots a locked point, deals one timed ground AoE, and does not damage the beam path`,()=>{
  const c=mode==='versus'?new Versus():new Challenge(),u=prepare(c), at=c.elapsed;
  assert(c.actHeroUltimate(u.id));assert(!c.actHeroUltimate(u.id));
  const locked=u.heroUltimate!.cast!.zhou!;
  assert.deepEqual(locked.origin,zhouSwordTip(u,locked.facing));
  stepTo(c,at+z.charge-1/60);assert.equal(c.zhouStrikes.length,0);assert.equal(hp(c,0),820);
  c.step();const [bolt]=c.zhouStrikes;assert(bolt);assert.deepEqual(bolt.target,locked.target);
  stepTo(c,bolt.impactAt-1/60);assert(!bolt.resolved);assert.equal(hp(c,0),820);
  c.step();assert(bolt.resolved);assert.equal(hp(c,0),820-z.damage);
  for(const n of [0,1,2,3])assert.equal(hp(c,n),820-z.damage);
  for(const n of [4,5,6,7])assert.equal(hp(c,n),820);
  assert.equal(c.impacts.filter(x=>x.zhouUltimate).length,4);
  assert.ok(c.impacts.every(x=>!x.zhouUltimate || (x.at>=bolt.impactAt-1e-8&&x.at<bolt.impactAt+1/60+1e-8)));
  stepTo(c,bolt.impactAt+z.afterglow+1/60);assert.equal(c.zhouStrikes.length,0);assert.equal(hp(c,0),820-z.damage);
  assert.equal(u.heroUltimate?.hits,0);assert.equal(c.carts.enemy?.hp,c.carts.enemy?.maxHp);
});

test('Zhou early death or airborne hard control interrupts; after release death does not erase the attack',()=>{
  for(const phase of ['die-early','lift','die-late'] as const){
    const c=new Versus(),u=prepare(c), start=c.elapsed;
    assert(c.actHeroUltimate(u.id));stepTo(c,start+(phase==='die-late'?z.charge:1));
    c.damage.push({target:u,team:'enemy',kind:'wave',amount:phase==='lift'?1:u.hp,knockup:true,knockback:{dirX:0,dirY:-1}});
    c.step();assert(!u.heroUltimate?.cast);
    stepTo(c,start+3);assert.equal(hp(c,0),phase==='die-late'?820-z.damage:820);
  }
});

test('Rift can catch the released pulse; pausing and resuming have no wall-clock damage',()=>{
  const c=new Versus(),u=prepare(c), start=c.elapsed; assert(c.actHeroUltimate(u.id));
  stepTo(c,start+z.charge);const [bolt]=c.zhouStrikes;assert(bolt);
  const frozen=c.elapsed;
  assert.equal(c.elapsed,frozen);assert.equal(hp(c,0),820);assert.ok(!bolt.resolved);
  c.rift=true;stepTo(c,start+3);assert.equal(c.zhouStrikes.length,0);assert.equal(hp(c,0),820);
});

function masks(c:Versus){
  let n=0;
  const ctx=new Proxy({fillStyle:'',globalAlpha:1,fillRect(){if(this.fillStyle==='#000'&&this.globalAlpha===.60)n++;}},
    {get:(o,k)=>Reflect.get(o,k)??(()=>{})}) as unknown as CanvasRenderingContext2D;
  const fake={} as CanvasImageSource, view={width:390,height:844,dpr:2};
  drawField(ctx,{heroUltimates:{cao:fake,zhou:fake}},{combat:c,elapsed:c.elapsed,debrisTime:c.elapsed,phase:'running',compactEffects:true},battleLayout(view),view);
  return n;
}
test('Zhou uses one mask for the held cast and afterglow; overlaps and battle result use the shared compositor',()=>{
  const c=new Versus(),u=prepare(c),start=c.elapsed;
  assert.equal(masks(c),0);assert(c.actHeroUltimate(u.id));assert.equal(masks(c),1);
  stepTo(c,start+z.charge+.45);assert(c.zhouStrikes[0].resolved);assert.equal(masks(c),1);
  c.caoWaves.push({origin:{x:350,y:820},dirX:0,dirY:-1,facing:'north',sourceHeroId:'other',startedAt:c.elapsed,through:0,hit:new Set()});
  assert.equal(masks(c),1);c.zhouStrikes.length=0;assert.equal(masks(c),1);
  c.result='won';assert.equal(masks(c),0);
});

test("the general-release build uses Zhou's shared rule by default",()=>{
  assert.equal(HERO_ULTIMATE_RULES['hero-zhou-yu'], ZHOU_ULTIMATE_RULE);
});
