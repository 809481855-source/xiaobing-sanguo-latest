import assert from 'node:assert/strict';
import test from 'node:test';
import { drawField } from '../src/battle/field.ts';
import { battleLayout } from '../src/battle/layout.ts';
import { CAO_ULTIMATE, caoSweptHit, caoWavePoint, caoWeaponSocket } from '../src/battle/combat/cao-cao-ultimate.ts';
import { caoWaveVisible } from '../src/battle/cao-ultimate-fx.ts';
import { ARENA, TORNADO_REACTION } from '../src/battle/combat/config.ts';
import { createBattleFormation } from '../src/battle/combat/formation.ts';
import { CombatSimulation } from '../src/battle/combat/simulation.ts';
import type { Damage, Soldier, SoldierSpawn } from '../src/battle/combat/model.ts';
import { ChallengeCombat } from '../src/challenge/combat.ts';

const hero: SoldierSpawn={id:'cao',hero:'hero-cao-cao',team:'ally',troop:'cavalry',x:360,y:1100};
const foe=(id:string,x:number,y:number):SoldierSpawn=>({id,x,y,team:'enemy',troop:'guard',anchored:true,maxHp:1000});
const enemies=[foe('first',403,930),foe('second',460,720),foe('third',465,520),foe('outside',100,820),{...foe('air',435,610),airborne:true}];
const ally={...foe('friend',341,725),team:'ally' as const};
const cartBases=createBattleFormation(()=>.5).carts;
const carts={ally:{...cartBases.ally,cannon:undefined},enemy:{...cartBases.enemy,cannon:undefined}};
class Versus extends CombatSimulation {
  queued: Damage[]=[];
  constructor(units: readonly SoldierSpawn[] = [hero, ...enemies, ally]) {super({soldiers:units,carts},()=>.5);}
  protected override appendModeDamage(damage: Damage[]){damage.push(...this.queued.splice(0));}
}
class Challenge extends ChallengeCombat {
  constructor(){
    super([],()=>.5);
    assert(this.roster.recruitGeneral(hero,hero.hero!,hero.troop,0));
    for(const unit of [...enemies,ally]) this.roster.spawnRecruit(unit,0,undefined,{moveSpeed:0,maxHp:1000,airborne:unit.airborne});
    this.commanders!.ally.nextWaveAt=Infinity;
    this.carts.ally.cannon!.readyAt=Infinity;
  }
  protected override beforeAttacks() {}
}
const tick=(c:{step():void},count:number)=>{for(let i=0;i<count;i++)c.step();};
function prepare(combat: Versus|Challenge) {
  for (const u of combat.soldiers) u.readyAt=Infinity;
  tick(combat,45);
  const caster=combat.soldiers.find(u=>u.hero==='hero-cao-cao')!;
  caster.heroUltimate!.cooldownReadyAt=combat.elapsed;
  return caster;
}
function find(combat:Versus|Challenge,u: SoldierSpawn){return combat.soldiers.find(v=>v.x===u.x&&v.y===u.y)!;}
for(const name of ['versus','challenge'] as const) test(`${name}: charge, sweep and leave after one hit per enemy`,()=>{
  const sim = name==='challenge'?new Challenge():new Versus(), caster=prepare(sim);
  const first=find(sim,enemies[0]), second=find(sim,enemies[1]), third=find(sim,enemies[2]);
  assert.ok(sim.actHeroUltimate(caster.id));assert.equal(sim.actHeroUltimate(caster.id),false);
  const due=caster.heroUltimate!.cast!.releaseAt;
  assert.equal(sim.caoWaves.length,0);
  while(sim.elapsed+1/60<due-1e-8)sim.step();
  assert.equal(sim.caoWaves.length,0);assert.equal(first.hp,1000);
  sim.step(); const [wave]=sim.caoWaves;
  assert(wave);assert.deepEqual(wave.origin,caoWeaponSocket(caster,wave.facing,true));
  const hits=new Map<string,number>();
  for(let i=0;i<180;i++){
    sim.step();
    for(const h of sim.impacts)if(h.caoUltimate&&!hits.has(h.targetId))hits.set(h.targetId,h.at);
  }
  for(const u of [first,second,third])assert.equal(u.hp,1000-CAO_ULTIMATE.damage,u.id);
  assert(hits.get(first.id)!<hits.get(second.id)!&&hits.get(second.id)!<hits.get(third.id)!);
  assert.equal(hits.size,3); assert.equal(find(sim,enemies[3]).hp,1000);assert.equal(find(sim,enemies[4]).hp,1000);assert.equal(find(sim,ally).hp,1000);
  assert.equal(caster.heroUltimate?.hits,0);assert.equal(sim.caoWaves.length,0);
  if(sim.carts.enemy)assert.equal(sim.carts.enemy.hp,sim.carts.enemy.maxHp);
});

test('Cao Cao cannot release when killed on the due tick or knocked up during charge',()=>{
  for(const lethal of [true,false]){
    const sim=new Versus(), caster=prepare(sim);
    assert(sim.actHeroUltimate(caster.id));
    const due=caster.heroUltimate!.cast!.releaseAt;
    if(lethal){while(sim.elapsed+1/60<due-1e-8)sim.step();}
    else tick(sim,8);
    sim.queued.push({target:caster,kind:'wave',team:'enemy',amount:lethal?caster.hp:1,knockback:{dirX:0,dirY:-1},knockup:true});
    sim.step();assert(!caster.heroUltimate?.cast);
    tick(sim,60);assert.equal(sim.caoWaves.length,0);
  }
  const sim=new Versus(), caster=prepare(sim);
  caster.knockback={at:sim.elapsed,dirX:0,dirY:1,...TORNADO_REACTION};
  assert.equal(sim.actHeroUltimate(caster.id),false);
});

test('a detached wave follows its locked line independent of both dead caster and original target',()=>{
  const sim=new Versus(), caster=prepare(sim);
  assert(sim.actHeroUltimate(caster.id));
  tick(sim,56);
  const [wave]=sim.caoWaves; assert(wave);
  const dir=[wave.dirX,wave.dirY];
  const first=find(sim,enemies[0]),second=find(sim,enemies[1]);
  for(const unit of [caster,first])sim.queued.push({target:unit,kind:'wave',amount:unit.hp,team:unit.team==='ally'?'enemy':'ally'});
  tick(sim,38);
  assert.equal(caster.hp,0);assert.equal(first.hp,0);assert.equal(second.hp,1000-CAO_ULTIMATE.damage);
  assert.deepEqual([wave.dirX,wave.dirY],dir);
});

test('diagonal sweep uses the whole swept front but not its shadow tail; off-screen owns its end',()=>{
  const w={dirX:.6,dirY:.8,origin:{x:301,y:603},sourceHeroId:'cao',startedAt:1,facing:'south-east'} as const;
  const candidate=(along:number,side:number)=>({x:301+.6*along-.8*side,y:603+.8*along+.6*side,radius:20});
  assert(caoSweptHit(w,20,250,candidate(133,CAO_ULTIMATE.halfHitWidth+19)));
  assert(!caoSweptHit(w,20,250,candidate(133,CAO_ULTIMATE.halfHitWidth+21)));
  assert(!caoSweptHit(w,240,250,candidate(155,0)));
  assert(caoSweptHit(w,0,250,candidate(133,0)));
  assert(caoWaveVisible(w,1.65,{x:0,y:0},{x:720,y:1600}));
  assert(!caoWaveVisible(w,3.4,{x:0,y:0},{x:720,y:1600}));
  assert(caoWavePoint(w,3).x>ARENA.right);
});

function maskCount(sim: Versus) {
  let count=0;
  const ctx = new Proxy({ fillStyle:'',globalAlpha:1,fillRect() {if(this.fillStyle==='#000'&&this.globalAlpha===.6)count++;} },{
    get:(obj,key)=>Reflect.get(obj,key)??(()=>{}),
  }) as unknown as CanvasRenderingContext2D;
  const view={width:390,height:844,dpr:2};
  drawField(ctx,{heroUltimates:{cao:{} as CanvasImageSource}}, {combat:sim,phase:'running',elapsed:sim.elapsed,debrisTime:sim.elapsed,compactEffects:true},battleLayout(view),view);
  return count;
}
test('Cao mask fades in to a single 60% layer, overlapping waves share it and finished battles restore',()=>{
  const sim=new Versus(), caster=prepare(sim);
  assert.equal(maskCount(sim),0);
  assert(sim.actHeroUltimate(caster.id));assert.equal(maskCount(sim),0);
  tick(sim,12); assert.equal(maskCount(sim),1); // Gradually reaches 60% by 0.2s.
  // Multiple active instances share the same single mask.
  tick(sim,45); const [wave]=sim.caoWaves; assert(wave);
  sim.caoWaves.push({...wave,hit:new Set()});
  assert.equal(maskCount(sim),1);
  sim.caoWaves.pop();assert.equal(maskCount(sim),1);
  sim.result='won';assert.equal(maskCount(sim),0);
});