import test from 'node:test';
import assert from 'node:assert/strict';
import { CombatSimulation } from '../src/battle/combat/simulation.ts';
import { BattleRoster } from '../src/battle/combat/roster.ts';
import { createBattleFormation, COMMANDERS } from '../src/battle/combat/formation.ts';
import { COMBAT_STEP, RECRUIT_STATS } from '../src/battle/combat/config.ts';
import { ChallengeCombat } from '../src/challenge/combat.ts';
import { BRAWLER_EPISODE, StoryCombat } from '../src/story/episode.ts';
import type { Soldier } from '../src/battle/combat/model.ts';

const rng=()=>.5;
for(const mode of ['versus','challenge','story'] as const) test(`${mode}: player lord replaces all lanterns with normal archers without altering the wave`,()=>{
  const sim=mode==='versus' ? new CombatSimulation(createBattleFormation(rng,null,true),rng)
    : mode==='challenge' ? new ChallengeCombat([],rng,true) : new StoryCombat([],rng,true,BRAWLER_EPISODE,[]);
  const seen=new Map<string,Soldier>();
  for(let i=0;i<Math.ceil((COMMANDERS.ally.firstWaveAt+COMMANDERS.ally.waveInterval+1)/COMBAT_STEP);i++){
    sim.step();
    for(const unit of sim.soldiers) if(unit.team==='ally' && unit.recruitedAt!==undefined) seen.set(unit.id,unit);
  }
  const recruits=[...seen.values()];
  assert.ok(recruits.length>=COMMANDERS.ally.wave.length*2);
  const archers=recruits.filter(unit=>unit.troop==='archer');
  assert.ok(archers.length>=4);
  assert.ok(archers.every(unit=>unit.recruitKind==='troop4' && !unit.airborne));
  assert.ok(recruits.every(unit=>unit.recruitKind!=='troop2'));
  assert.ok(archers.every(unit=>unit.stats===RECRUIT_STATS.archer));
  assert.deepEqual(recruits.slice(0,COMMANDERS.ally.wave.length).map(unit=>unit.troop),COMMANDERS.ally.wave.map(point=>point.troop));
  if(mode==='versus') assert.ok(sim.soldiers.some(unit=>unit.team==='enemy' && unit.recruitKind==='troop2' && unit.airborne));
});

test('lord summons use the replacement on both entry paths but enemy and explicit direct spawns retain lanterns',()=>{
  const roster=new BattleRoster({soldiers:[],carts:{ally:{x:360,y:1400,radius:30,maxHp:100},enemy:{x:360,y:200,radius:30,maxHp:100}}},rng);
  for(const team of ['ally','enemy'] as const){
    assert.equal(roster.summon(team,[{troop:'archer',x:300,y:850},{troop:'archer',x:400}],10,0),2);
    const archers=roster.teams[team];
    assert.deepEqual(archers.map(u=>u.recruitKind),team==='ally'?['troop4','troop4']:['troop2','troop4']);
    assert.deepEqual(archers.map(u=>!!u.airborne),team==='ally'?[false,false]:[true,false]);
    assert.equal(archers[0].entry,undefined); assert.ok(archers[1].entry);
  }
  const separate=new BattleRoster({soldiers:[],carts:{ally:{x:360,y:1400,radius:30,maxHp:100}}},rng);
  const existing=separate.spawnRecruit({team:'ally',troop:'archer',x:360,y:800},0);
  assert.equal(existing.recruitKind,'troop2'); assert.equal(existing.airborne,true);
});
