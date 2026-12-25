import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import masks from '../assets/battle/vfx/hero-burst-hit-masks.json' with {type:'json'};
import { touchesHeroBurstArt } from '../src/battle/combat/hero-burst-mask.ts';
import { CombatSimulation } from '../src/battle/combat/simulation.ts';
import { resolveHeroWave } from '../src/battle/combat/hero-projectile.ts';
import { HERO_SKILLS } from '../src/battle/combat/hero-skill-rules.ts';
import { hitY } from '../src/battle/combat/damage.ts';
import type { CombatBoard, Damage, HeroSkillCue, Projectile, SoldierSpawn } from '../src/battle/combat/model.ts';
import { BATTLE_FORMATION } from './fixtures/battle.ts';

const carts = { ally: { ...BATTLE_FORMATION.carts.ally, cannon: undefined }, enemy: { ...BATTLE_FORMATION.carts.enemy, cannon: undefined } };
function fixture(team:'ally'|'enemy',style:'halberd'|'wind'|'petal'|'shadow'|'flame', neighbour?:{x:number;y:number}) {
  const other=team==='ally'?'enemy':'ally';
  const units:SoldierSpawn[]=[{id:'primary',team:other,troop:'guard',x:300,y:800,maxHp:500},
    ...(neighbour?[{id:'neighbour',team:other,troop:'guard' as const,...neighbour,maxHp:500}]:[])];
  const sim=new CombatSimulation({carts,soldiers:units},()=>.5);
  for(const [i,u] of sim.soldiers.entries()) {u.radius=1;if(i&&neighbour)u.y+=neighbour.y-hitY(u);}
  const y=hitY(sim.soldiers[0]);
  const shot:Projectile={kind:'wave',team,x:100,y,dirX:1,dirY:0,targetId:'primary',damage:20,speed:940,traveled:0,style,
    heroWave:{style,origin:{x:100,y},limit:500,variant:'main',hits:new Set(),canHitCart:false}};
  const board:CombatBoard={soldiers:sim.soldiers,carts:sim.carts,
    teams:{ally:sim.soldiers.filter(u=>u.team==='ally'),enemy:sim.soldiers.filter(u=>u.team==='enemy')},
    entities:new Map(sim.soldiers.map(u=>[u.id,u]))};
  const damage:Damage[]=[],cues:HeroSkillCue[]=[];
  resolveHeroWave(board,shot,260,1,damage,cues,[]);return {damage,cues};
}

for(const style of ['halberd','wind','petal','shadow','flame'] as const) {
  test(`${style}: the hit mask is tied to the source PNG`,()=>{
    const entry=masks.styles[style], data=readFileSync(new URL(`../assets/battle/vfx/${entry.file}`,import.meta.url));
    assert.equal(createHash('sha256').update(data).digest('hex'),entry.sha256);
    assert.equal(entry.bits.length,1024);
  });
  for(const team of ['ally','enemy'] as const) test(`${team} ${style}: transparent gaps cannot cause splash damage`,()=>{
    const initial=fixture(team,style),center=initial.cues.find(c=>c.kind==='burst');assert.ok(center);
    const rule=HERO_SKILLS[style],entry=masks.styles[style],rx=rule.burstAlong??rule.burst, width=rx*entry.widthFactor,height=rule.burst*entry.heightFactor;
    let inside:{x:number;y:number}|undefined,outside:{x:number;y:number}|undefined;
    for(let row=0;row<64;row++)for(let col=0;col<64;col++){
      const dx=(col+.5)*width/64-width/2,dy=(row+.5)*height/64-height/2;
      if((dx/rx)**2+(dy/rule.burst)**2>.95 || Math.abs(dy)<=rule.across+3)continue;
      const visible=touchesHeroBurstArt(style,dx,dy,1,rule.burst,rx);
      if(visible&&!inside)inside={x:center.x+dx,y:center.y+dy};
      if(!visible&&!outside)outside={x:center.x+dx,y:center.y+dy};
    }
    assert.ok(inside,'fixture needs a visible patch away from the flight');
    assert.ok(outside,'fixture needs a transparent patch inside the old area circle');
    assert.ok(fixture(team,style,inside).damage.some(d=>d.target.id==='neighbour'));
    assert.ok(!fixture(team,style,outside).damage.some(d=>d.target.id==='neighbour'));
  });
}
