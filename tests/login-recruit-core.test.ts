import assert from 'node:assert/strict';
import test from 'node:test';
import { BattleGame } from '../src/battle/game.ts';
import { loadBattleCoreArt } from '../src/battle/art.ts';
import { LOGIN_IMAGES } from '../src/resources.ts';
import { NEW_RECRUIT_SOURCES, NEW_RECRUIT_WALK_SOURCES } from '../src/battle/new-recruits.ts';
import { runtimeAtlas } from '../src/battle/trimmed-atlas.ts';

const flush=()=>new Promise<void>(resolve=>setImmediate(resolve));
const img={width:720,height:1600} as CanvasImageSource;

test('web progressive boot renders the real login composite before enabling fallback controls', async () => {
  const images=new Map(LOGIN_IMAGES.map(path=>[path,{path,width:720,height:1600} as unknown as CanvasImageSource]));
  const frames: ((time:number)=>void)[]=[];const painted:CanvasImageSource[]=[];
  const ctx=new Proxy({drawImage:(image:CanvasImageSource)=>painted.push(image)}, {get:(t,k)=>k in t?Reflect.get(t,k):()=>{}}) as unknown as CanvasRenderingContext2D;
  const game=new BattleGame({context:ctx,surface:{width:0,height:0},progressiveArt:true,requireLoginArt:true,
    requestFrame:cb=>frames.push(cb),loadImage:async path=>images.get(path)??img});
  game.resize({width:360,height:800,dpr:1});await game.load();frames.shift()?.(0);
  assert.equal(painted[0],images.get(LOGIN_IMAGES[1]));
});

test('new soldier and walk pages are mandatory before the battlefield opens', async () => {
  const first=runtimeAtlas(NEW_RECRUIT_SOURCES[0][1]);let release!:()=>void;
  const held=new Promise<CanvasImageSource>(resolve=>{release=()=>resolve(img)});let settled=false;
  const loading=loadBattleCoreArt(async path=>path===first?held:img).then(art=>{settled=true;return art});
  await flush();assert.equal(settled,false,'do not open battle with the old soldier fallback');release();
  const art=await loading;
  for(const [kind] of NEW_RECRUIT_SOURCES)assert.ok(art.newRecruits?.[kind],kind);
  for(const [kind] of NEW_RECRUIT_WALK_SOURCES)assert.ok(art.newRecruitWalks?.[kind],kind);
});

test('both teams use new artwork even for a soldier without an explicit recruit kind', async () => {
  const { newRecruitFrame } = await import('../src/battle/new-recruits.ts');
  const { atlasImageSource } = await import('../src/battle/trimmed-atlas.ts');
  const requested:string[]=[];const art=await loadBattleCoreArt(async path=>{requested.push(path);return img});
  assert.ok(!requested.some(path=>path.startsWith('assets/battle/troop-motion/')));
  for(const team of ['ally','enemy'] as const) for(const [troop,kind] of [['guard','troop3'],['lancer','troop1'],['archer','troop4'],['cavalry','troop5']] as const){
    const unit={team,troop,hp:1,strikeUntil:0,mode:'idle',aimX:0,aimY:team==='ally'?-1:1,stats:{windup:1}} as never;
    const frame=newRecruitFrame(art,unit,1);assert.ok(frame);assert.equal(frame.kind,kind);assert.equal(atlasImageSource(frame.image),img);
  }
});

test('all current hero atlases are ready before recruitment cards can be shown', async () => {
  const { HERO_ATTACK_SOURCES } = await import('../src/resources.ts');
  const { atlasImageSource } = await import('../src/battle/trimmed-atlas.ts');
  const first=runtimeAtlas(HERO_ATTACK_SOURCES.find(([hero])=>hero==='hero-cao-cao')![1]);
  let release!:()=>void; let settled=false;
  const held=new Promise<CanvasImageSource>(resolve=>{release=()=>resolve(img)});
  const loading=loadBattleCoreArt(async path=>path===first?held:img).then(art=>{settled=true;return art});
  await flush();assert.equal(settled,false,'do not reveal a legacy hero while its current atlas loads');release();
  const art=await loading;
  for(const [hero] of HERO_ATTACK_SOURCES){assert.ok(art.heroAttacks?.[hero],hero);assert.equal(atlasImageSource(art.heroAttacks![hero]!.image),img);}
});
