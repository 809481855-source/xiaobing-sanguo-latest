import test from 'node:test';
import assert from 'node:assert/strict';
import { BATTLE_FORMATION } from './fixtures/battle.ts';
import { BattleState } from '../src/battle/state.ts';
import { ChallengeState } from '../src/challenge/state.ts';
import { BRAWLER_EPISODE, StoryState } from '../src/story/episode.ts';
import { drawField } from '../src/battle/field.ts';
import { battleLayout } from '../src/battle/layout.ts';
import type { Art } from '../src/battle/art.ts';
import type { FieldState } from '../src/battle/combat/presentation.ts';

const rng=()=>.5;
for(const mode of ['versus','challenge','story'] as const) test(`${mode}: heroes, both boss types and hero projectiles render above ground and airborne troops`,()=>{
  const state=mode==='versus' ? new BattleState({...BATTLE_FORMATION, deploymentTime:0, generalInterval:undefined, command:undefined, soldiers:[]})
    : mode==='challenge' ? new ChallengeState(rng,true) : new StoryState(BRAWLER_EPISODE,[],()=>{},rng);
  state.action('start');
  const combat=state.combat, roster=combat['roster'];
  for(const u of combat.soldiers) u.hp=0;
  roster.spawnRecruit({team:'ally',troop:'guard',x:360,y:1100,anchored:true},0);
  roster.spawnRecruit({team:'enemy',troop:'lancer',x:360,y:1200,airborne:true,anchored:true},0);
  roster.recruitGeneral({id:'test-hero',team:'ally',x:360,y:460},'hero-liu-bei','guard',0);
  const brawler=roster.spawnStoryBoss({troop:'guard',hero:'hero-brawler',storyBossForm:1,x:360,y:550,anchored:true},{});
  const scientist=roster.spawnStoryBoss({troop:'guard',storyBossForm:1,x:360,y:650,anchored:true},{});
  // Keep the same real render pipeline while making the displayed cases deterministic.
  brawler.readyAt=scientist.readyAt=Infinity;
  Object.defineProperty(combat, 'brawlerJumpEffects', {value:[{x:360,y:420,at:state.debrisTime}], configurable:true});
  combat.projectiles.push({kind:'wave',team:'ally',targetId:'test-target',damage:1,speed:500,x:360,y:430,dirX:0,dirY:-1,traveled:60,style:'twin',
    heroCast:{hero:'hero-liu-bei',x:360,y:460,dirX:0,dirY:-1,targetDistance:200,projectileY:420},
    heroWave:{style:'twin',limit:300,origin:{x:360,y:420},variant:'main',canHitCart:false,hits:new Set(),grazed:new Set()}});
  const art={ 'ally-guard':{key:'troop'}, 'enemy-lancer':{key:'air-troop'}, 'hero-liu-bei':{key:'hero'},
    brawlerStills:{key:'brawler'}, brawlerLanding:{key:'brawler-fx'}, storyBodies:{1:{key:'scientist'}}, heroSkills:{twin:{key:'skill'}} } as unknown as Art;
  const order:string[]=[]; const noop=()=>{};
  const ctx=new Proxy({globalAlpha:1,drawImage:(image:{key?:string})=>{if(image.key)order.push(image.key)},
    createLinearGradient:()=>({addColorStop:noop})},{get:(o,k)=>k in o?Reflect.get(o,k):noop}) as unknown as CanvasRenderingContext2D;
  const view={width:720,height:1600,dpr:1};
  drawField(ctx,art,state as unknown as FieldState,battleLayout(view),view);
  for(const name of ['troop','air-troop','hero','brawler','scientist','skill','brawler-fx']) assert.ok(order.includes(name),`${name} missing: ${order}`);
  for(const lower of ['troop','air-troop']) for(const upper of ['hero','brawler','scientist','skill','brawler-fx'])
    assert.ok(order.lastIndexOf(lower)<order.indexOf(upper),`${lower} must precede ${upper}: ${order}`);
  assert.ok(order.indexOf('hero')<order.indexOf('brawler') && order.indexOf('brawler')<order.indexOf('scientist'),`hero/boss depth: ${order}`);
});
