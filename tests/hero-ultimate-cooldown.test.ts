import test from 'node:test';
import assert from 'node:assert/strict';
import { createBattleFormation } from '../src/battle/combat/formation.ts';
import { initHeroUltimates, HERO_ULTIMATE_RULES, heroUltimateReady } from '../src/battle/combat/hero-ultimate.ts';
import type { CombatBoard } from '../src/battle/combat/model.ts';
import { CombatSimulation } from '../src/battle/combat/simulation.ts';
import { ChallengeCombat } from '../src/challenge/combat.ts';
import { LAB_EPISODE, StoryCombat } from '../src/story/episode.ts';
import type { SoldierSpawn } from '../src/battle/combat/model.ts';

const heroes = [
  ['hero-cao-cao',10], ['hero-zhuge-liang',11], ['hero-zhou-yu',12], ['hero-guan-yu',15],
] as const;
function battle() {
  const formation = createBattleFormation(() => .5);
  const soldiers: SoldierSpawn[] = heroes.map(([hero],i) => ({id:hero,hero,troop:'guard',team:'ally',x:100+i*140,y:1000,maxHp:100000}));
  soldiers.push({id:'enemy',troop:'guard',team:'enemy',x:360,y:300,maxHp:100000});
  const sim = new CombatSimulation({soldiers,carts:{ally:{...formation.carts.ally,cannon:undefined},enemy:{...formation.carts.enemy,cannon:undefined}}},()=>.5);
  for (const unit of sim.soldiers) unit.readyAt=Infinity;
  return sim;
}
function stepUntil(sim: CombatSimulation, time:number) { while(sim.elapsed + 1e-9 < time) { const before=sim.elapsed; sim.step(); assert.ok(sim.elapsed>before, `simulation ended at ${before}`); } }

test('four independent ultimate cooldowns count from entering battle and not from hits', () => {
  const sim=battle(); sim.step();
  const units=heroes.map(([id])=>sim.soldiers.find(u=>u.id===id)!);
  for(const unit of units) { unit.readyAt=Infinity; assert.equal(sim.actHeroUltimate(unit.id),false); }
  // No target is supplied, so elapsed time alone must make each hero ready.
  const start=sim.elapsed;
  for(let i=0;i<heroes.length;i++) {
    const [id,seconds]=heroes[i];
    const unit=units[i];
    assert.ok(unit.heroUltimate);
    const due=start+seconds;
    stepUntil(sim,due-1/60); assert.equal(sim.actHeroUltimate(id),false,`${id} not early`);
    stepUntil(sim,due); assert.equal(sim.actHeroUltimate(id),true,`${id} ready`);
    assert.equal(sim.actHeroUltimate(id),false,`${id} cannot cast twice`);
  }
});

test('cooldown starts at actual entry time rather than while approaching the field', () => {
  const unit = { hero:'hero-cao-cao', hp:100, entry:{}, enteredAt:undefined } as any;
  const board = { teams:{ally:[unit],enemy:[]} } as unknown as CombatBoard;
  initHeroUltimates(board,HERO_ULTIMATE_RULES,3); assert.equal(unit.heroUltimate,undefined);
  unit.entry=undefined; unit.enteredAt=5;
  initHeroUltimates(board,HERO_ULTIMATE_RULES,5+1/60);
  assert.equal(unit.heroUltimate.cooldownReadyAt,15);
  assert.equal(heroUltimateReady(unit.heroUltimate,14.99),false);
  assert.equal(heroUltimateReady(unit.heroUltimate,15),true);
  initHeroUltimates(board,HERO_ULTIMATE_RULES,16); assert.equal(unit.heroUltimate.cooldownReadyAt,15);
});

test('cooldown starts on successful cast and runs during cast without allowing a duplicate', () => {
  const sim=battle(); sim.step(); const unit=sim.soldiers.find(u=>u.id==='hero-cao-cao')!;
  unit.readyAt=Infinity; const first=sim.elapsed+10;
  stepUntil(sim,first); assert.equal(sim.actHeroUltimate(unit.id),true);
  const cast=unit.heroUltimate!.cast!; const due=unit.heroUltimate!.cooldownReadyAt!;
  assert.ok(Math.abs(due-(sim.elapsed+10))<1e-8);
  assert.equal(heroUltimateReady(unit.heroUltimate,sim.elapsed),false);
  assert.equal(sim.actHeroUltimate(unit.id),false);
  assert.equal(unit.heroUltimate!.cast,cast);
  stepUntil(sim,due-1/60); assert.equal(sim.actHeroUltimate(unit.id),false);
  stepUntil(sim,due); assert.equal(sim.actHeroUltimate(unit.id),true);
});

for (const mode of ['versus','challenge','story'] as const) {
  test(`${mode}: damage does not shorten cooldown; a paused simulation stays at the same readiness`, () => {
    const f=createBattleFormation(()=>.5);
    const sim=mode==='versus' ? new CombatSimulation({soldiers:[],carts:{ally:{...f.carts.ally,cannon:undefined},enemy:{...f.carts.enemy,cannon:undefined}}},()=>.5)
      : mode==='challenge' ? new ChallengeCombat([],()=>.5)
      : new StoryCombat([],()=>.5,false,LAB_EPISODE,[]);
    const hero=sim['roster'].spawnRecruit({id:'caster',hero:'hero-guan-yu',team:'ally',troop:'guard',x:360,y:900,maxHp:100000,anchored:true},0);
    const target=sim['roster'].spawnRecruit({id:'dummy',team:'enemy',troop:'guard',x:360,y:800,maxHp:100000,anchored:true},0);
    hero.stats={...hero.stats,moveSpeed:0}; target.stats={...target.stats,moveSpeed:0}; target.readyAt=Infinity;
    for(const cart of Object.values(sim.carts)) if(cart?.cannon)cart.cannon.readyAt=Infinity;
    if(sim.commanders?.ally)sim.commanders.ally.nextWaveAt=Infinity;
    for(let i=0;i<300 && !hero.heroUltimate;i++)sim.step();
    assert.ok(hero.heroUltimate); const due=hero.heroUltimate.cooldownReadyAt!;
    for(let i=0;i<180;i++)sim.step();
    assert.ok(target.hp<target.maxHp,'real attacks occurred');
    assert.equal(hero.heroUltimate!.cooldownReadyAt,due);
    assert.equal(sim.actHeroUltimate(hero.id),false);
    const pausedTime=sim.elapsed, pausedDue=hero.heroUltimate!.cooldownReadyAt;
    // No simulation step while paused: elapsed time and deadline cannot change with wall time.
    assert.equal(sim.elapsed,pausedTime); assert.equal(hero.heroUltimate!.cooldownReadyAt,pausedDue);
    while(sim.elapsed+1e-8<due){const before=sim.elapsed;sim.step();assert.ok(sim.elapsed>before);}
    assert.equal(sim.actHeroUltimate(hero.id),true);
  });
}
