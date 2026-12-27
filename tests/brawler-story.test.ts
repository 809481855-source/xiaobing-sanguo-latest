import test from 'node:test';
import assert from 'node:assert/strict';
import { BRAWLER_EPISODE, LAB_EPISODE, StoryCombat, StoryState, STORY_EPISODES } from '../src/story/episode.ts';
import { BRAWLER_HERO, BRAWLER_PUNCH, BRAWLER_BOSS_TROOP_DAMAGE } from '../src/battle/combat/brawler-punch.ts';
import { brawlerFistDirection, drawBrawlerLanding, drawBrawlerPunchFx, drawBrawlerWarning } from '../src/battle/brawler-fx.ts';
import { battleShake } from '../src/battle/camera-shake.ts';
import { BRAWLER_ENTRANCE, brawlerLeapPose } from '../src/story/brawler-entrance.ts';
import { BRAWLER_SLAM, BrawlerSlam, brawlerSlamPose, insideBrawlerSlam } from '../src/story/brawler-slam.ts';
import { releaseBrawlerFist, advanceBrawlerFists } from '../src/battle/combat/brawler-fist.ts';
import { applyDamage } from '../src/battle/combat/damage.ts';
import { BattleRoster } from '../src/battle/combat/roster.ts';
import { SCIENTIST_RESCUE } from '../src/story/scientist-rescue.ts';
import { COMBAT_STEP } from '../src/battle/combat/config.ts';
import { HERO_CARD_ACTIONS } from '../src/battle/combat/player-progression.ts';
import { CombatSimulation } from '../src/battle/combat/simulation.ts';
import { createBattleFormation } from '../src/battle/combat/formation.ts';
import { ChallengeState } from '../src/challenge/state.ts';
import type { Damage } from '../src/battle/combat/model.ts';

const rng = () => .125;
const tick = (combat: StoryCombat, seconds: number) => { for (let n = Math.ceil(seconds / COMBAT_STEP); n > 0; --n) combat.step(); };
const stayOut = (c: StoryCombat) => {
  c.carts.ally.cannon = undefined;
  const commander = c.commanders!.ally;
  commander.nextWaveAt = Infinity;
  commander.lord!.nextHealAt = Infinity;
};

test('the second story episode keeps waves, enemy elites, centered entrance, and a single untimed boss', () => {
  assert.deepEqual(STORY_EPISODES.map(e => e.id), [LAB_EPISODE.id, BRAWLER_EPISODE.id, 'demon-lubu']);
  const c = new StoryCombat([], rng, true, BRAWLER_EPISODE, []); stayOut(c);
  assert.equal(c.timeLimit, undefined);
  assert.equal(c.progression?.coins, 30);
  const seen = new Set<string>(), ordinary = new Set<string>(), elite = new Set<string>();
  for (let i = 0; i < 24000 && !c.boss; i++) {
    c.step(); seen.add(c.stage);
    for (const unit of c.soldiers) if (unit.hp && unit.team === 'enemy' && !unit.storyBossForm) {
      (unit.elite ? elite : ordinary).add(unit.id);
      unit.hp = 0; unit.fallAt = c.elapsed;
    }
  }
  assert.equal(ordinary.size, 28 + BRAWLER_EPISODE.elite.escorts); assert.equal(elite.size, 2);
  assert.deepEqual([...seen], ['soldiers', 'elites', 'arrival', 'form-one']);
  assert.equal(c.objectiveCount, ordinary.size + elite.size + 1);
  assert.equal(c.boss!.hero, BRAWLER_HERO);
  assert.deepEqual([c.boss!.x, c.boss!.y], [360, 800]);
  assert.equal(c.boss!.airborne, undefined);
  c.boss!.hp = 0;
  c.step(); assert.equal(c.stage, 'rescue');
  assert.equal(c.result, 'won', 'combat simulation stops while StoryState handles the treatment scene');
  assert.equal(c.scientistRift.busy, false); assert.equal(c.brawlerSlam, undefined);
});

test('the leap moves above its stable ground path, lands once on center, and delays combat until recovery', () => {
  const landing = { x: 360, y: 800 };
  const launch = brawlerLeapPose(0, landing)!;
  assert.equal(launch.y, BRAWLER_ENTRANCE.launchY);
  assert.ok(launch.y < 0 && launch.x < landing.x && launch.lift === 0);
  const airborne = brawlerLeapPose(BRAWLER_ENTRANCE.flight / 2, landing)!;
  assert.equal(airborne.lift, BRAWLER_ENTRANCE.apex);
  assert.ok(airborne.y < landing.y && airborne.x > launch.x);
  assert.deepEqual(brawlerLeapPose(BRAWLER_ENTRANCE.flight, landing), {
    ...landing, lift: 0, cel: 4, startY: BRAWLER_ENTRANCE.launchY, centerY: landing.y,
  });
  const state = new StoryState(BRAWLER_EPISODE, [], () => assert.fail('arrival cannot award'), rng);
  state.action('start'); const c = state.combat; stayOut(c); tick(c, c.deploymentTime);
  c.stage = 'arrival'; c['transitionAt'] = c.elapsed;
  const start = c.elapsed, hp = c.carts.ally.hp;
  assert.equal(c.bossApproach, undefined, 'the Brawler never uses the walking actor');
  tick(c, .4);
  assert.ok(c.brawlerLeap?.lift && !c.brawlerLanding && !c.boss);
  state.action('pause'); const stamp = c.elapsed; const pose = c.brawlerLeap;
  state.advance(.2); assert.equal(c.elapsed, stamp); assert.deepEqual(c.brawlerLeap, pose);
  state.action('resume');
  while (!c.brawlerLanding) c.step();
  const contact = c.brawlerLanding!;
  assert.ok(contact.at - start >= BRAWLER_ENTRANCE.flight && contact.at - start < BRAWLER_ENTRANCE.flight + COMBAT_STEP);
  assert.deepEqual([contact.x, contact.y, c.brawlerLeap?.cel], [360,800,4]);
  assert.equal(c.boss, undefined, 'falling/landing body is not targetable');
  assert.ok(battleShake(c, contact.at).y < -5);
  assert.deepEqual(battleShake(c, contact.at+.2), { x: 0, y: 0 });
  while (!c.boss) c.step();
  assert.ok(c.elapsed - start >= BRAWLER_ENTRANCE.flight + BRAWLER_ENTRANCE.settle - 1e-8);
  assert.equal(c.brawlerLanding, contact);
  assert.deepEqual([c.boss!.x, c.boss!.y, c.brawlerLeap], [360,800,undefined]);
  assert.equal(c.carts.ally.hp, hp, 'cinematic landing does not add battlefield damage');
  assert.equal(c.impacts.length, 0);
});

test('landing plays the 15 selected cels in order from the real touch point, once', () => {
  const draws: unknown[][] = [], points: unknown[][] = [];
  const ctx = { globalAlpha: 1, save() {}, restore() {},
    translate: (...args: unknown[]) => points.push(args),
    drawImage: (...args: unknown[]) => draws.push(args),
  } as unknown as CanvasRenderingContext2D;
  const image = {} as CanvasImageSource;
  const contact = { x: 360, y: 800, at: 1.587 };
  drawBrawlerLanding(ctx, image, contact, contact.at - .01);
  assert.equal(draws.length, 0, 'nothing on the ground before contact');
  for (let i = 0; i < 15; i++) {
    drawBrawlerLanding(ctx, image, contact, contact.at + i / 15);
    assert.deepEqual(draws[i].slice(0, 5), [image, i % 5 * 168, Math.floor(i / 5) * 88, 168, 88]);
    assert.deepEqual(points[i], [360, 801]);
    const [, , , , , x, y, w, h] = draws[i] as [unknown, number, number, number, number, number, number, number, number];
    assert.deepEqual([x + w / 2, y + h / 2], [0, 0]);
  }
  drawBrawlerLanding(ctx, image, contact, contact.at + 1);
  assert.equal(draws.length, 15, 'no loop or stuck last frame');
});

test('edge landing fits the outer wing without trimming source art, moving the core or changing vertical scale', () => {
  type Blit = [CanvasImageSource, number, number, number, number, number, number, number, number];
  const img = {} as CanvasImageSource;
  const paint = (x: number) => {
    const calls: Blit[] = [], origin: unknown[][] = [];
    const ctx = { globalAlpha:1, save(){}, restore(){}, translate:(...xy:unknown[])=>origin.push(xy),
      drawImage:(...args:Blit)=>calls.push(args) } as unknown as CanvasRenderingContext2D;
    drawBrawlerLanding(ctx,img,{x,y:810,at:2},2+5/15);
    assert.deepEqual(origin,[[x,811]]);
    return calls.sort((a,b)=>a[1]-b[1]);
  };
  const [center] = paint(360);
  for (const x of [80,125,595,640]) {
    const parts = paint(x);
    assert.equal(parts.length,2);
    const [l,r] = parts;
    assert.equal(l[1],0); assert.equal(l[1]+l[3],r[1]); assert.equal(r[1]+r[3],168);
    assert.ok(Math.abs(l[5]+l[7]-r[5])<1e-8,'no seam or double-drawn strip');
    assert.ok(l[5]+x>=4-1e-8 && r[5]+r[7]+x<=716+1e-8);
    for(const p of parts) assert.deepEqual([p[2],p[4],p[6],p[8]],[center[2],center[4],center[6],center[8]]);
    const core = x<360 ? r : l;
    assert.ok(Math.abs(core[5]+(84-core[1])*(core[7]/core[3]))<1e-8);
    assert.equal(core[7]/core[3],center[7]/center[3]);
  }
});

test('leap warning and damage use the same locked ground ellipse', () => {
  const calls: [string, unknown[]][] = [];
  const ctx = new Proxy({globalAlpha:1}, {get: (obj,k:string) => k==='globalAlpha' ? obj.globalAlpha : (...args:unknown[])=>calls.push([k,args])}) as unknown as CanvasRenderingContext2D;
  const { radius, aspectY } = BRAWLER_SLAM;
  const cast = { x:360,y:954,from:{x:360,y:800},at:3,launchAt:3.32,hitsAt:3.88 };
  drawBrawlerWarning(ctx,cast,3.4);
  assert.deepEqual(calls.find(([k])=>k==='ellipse')?.[1], [cast.x,cast.y,radius,radius*aspectY,0,0,Math.PI*2]);
  assert.equal(insideBrawlerSlam(cast,{x:cast.x+radius,y:cast.y}),true);
  assert.equal(insideBrawlerSlam(cast,{x:cast.x,y:cast.y-radius*aspectY}),true);
  assert.equal(insideBrawlerSlam(cast,{x:cast.x,y:cast.y-radius*aspectY-.01}),false);
  calls.length=0; drawBrawlerWarning(ctx,{...cast,landedAt:cast.hitsAt},cast.hitsAt);
  assert.equal(calls.length,0);
});

test('fire-fist uses all directional flight cels and begins the contact flash on the actual impact', () => {
  const draws: unknown[][] = []; const points: number[][] = [];
  const ctx = {globalAlpha:1,save(){},restore(){},rotate(){},translate:(...xy:number[])=>points.push(xy),
    drawImage:(...a:unknown[])=>draws.push(a)} as unknown as CanvasRenderingContext2D;
  const img = {} as CanvasImageSource, origin = {x:100,y:135}, contact={x:100,y:80};
  const facing = {dirX:0,dirY:-1};
  const cue = brawlerFistDirection(origin,contact,facing);
  assert.deepEqual(cue,facing);
  assert.strictEqual(brawlerFistDirection(origin,{x:100,y:160},facing),facing);
  for(const time of [0,.02,.04,.05,.09,.12,.16,.20]) drawBrawlerPunchFx(ctx,img,origin,cue,time,'fist',true,contact);
  assert.deepEqual(draws.map(d=>[d[1],d[2]]),Array.from({length:8},(_,i)=>[i%4*168,Math.floor(i/4)*112]));
  assert.deepEqual(points[0],[origin.x,origin.y]);
  assert.ok(points[1][1]>contact.y && points[1][1]<origin.y);
  assert.ok(points[3][1]-contact.y<2,'the large knuckle pose arrives alongside the contact spark');
  assert.deepEqual(points.at(-1),[contact.x,contact.y]);
  drawBrawlerPunchFx(ctx,img,contact,cue,0,'hit');
  assert.deepEqual(draws.at(-1)?.slice(1,5),[0,224,168,112]);
  assert.deepEqual(points.at(-1),[contact.x,contact.y]);
});

test('slam randomly selects troops or heroes, damages grounded enemies, punches three times and returns to center', () => {
  const board = new BattleRoster({ soldiers: [], carts: { ally: { x: 360, y: 1440, radius: 38, maxHp: 200 } } }, rng);
  const boss = board.spawnStoryBoss({ troop: 'guard', hero: BRAWLER_HERO, x: 360, y: 800, storyBossForm: 1 }, { damage: 44 });
  const make = (x:number,y:number,hero=false,airborne=false,team:'ally'|'enemy'='ally') =>
    board.spawnRecruit({ troop:'guard',hero:hero?'hero-guan-yu':undefined,x,y,team,airborne,anchored:true },0,undefined,{maxHp:5000});
  const troop=make(360,1000), hero=make(400,1000,true), air=make(370,940,true,true), enemy=make(355,936,true,false,'enemy');
  const slam = new BrawlerSlam(); slam.begin(0); slam.prepare(boss,BRAWLER_SLAM.first,board,()=>0);
  const cast=slam.cast!;
  assert.deepEqual([cast.x,cast.y,cast.from],[360,930,{x:360,y:800}]);
  const pose=brawlerSlamPose(cast,cast.launchAt+BRAWLER_SLAM.flight/2)!;
  assert.ok(pose.lift > 131 && pose.y > 800 && pose.y < cast.y);
  const hits: Damage[]=[];
  slam.resolve(boss,cast.hitsAt,board,hits); slam.resolve(boss,cast.hitsAt+.01,board,hits);
  assert.deepEqual(hits.map(h=>h.target.id),[troop.id,hero.id]);
  applyDamage(hits,[],[],[],cast.hitsAt,rng);
  assert.equal(troop.hp,5000-1440); assert.equal(hero.hp,5000-BRAWLER_SLAM.damage);
  assert.equal(air.hp,5000); assert.equal(enemy.hp,5000);
  let time=cast.hitsAt+BRAWLER_SLAM.recover;
  slam.prepare(boss,time,board,()=>0); assert.equal(boss.brawlerSlamming,undefined);
  for(let i=0;i<3;i++) { time+=1; boss.brawlerPunchAt=time; boss.strikeUntil=time; slam.prepare(boss,time,board,()=>0); }
  const back=slam.cast!; assert.equal(back.returning,true);
  slam.prepare(boss,time+BRAWLER_SLAM.flight/2,board,()=>0);
  assert.ok(boss.brawlerJumpLift! > 0);
  slam.resolve(boss,time+BRAWLER_SLAM.flight,board,hits); assert.equal(hits.length,2,'return does not damage');
  slam.prepare(boss,time+BRAWLER_SLAM.flight,board,()=>0);
  assert.deepEqual([boss.x,boss.y],[360,800]);
  slam.prepare(boss,time+BRAWLER_SLAM.flight+BRAWLER_SLAM.cooldown,board,()=>.99);
  assert.ok(slam.cast && !slam.cast.returning);
  assert.ok(slam.cast!.x > 360,'next leap can randomly select the hero');
  slam.clear(boss); assert.equal(slam.landing,undefined);
});

test('boss slam covers the landing art and defeats a group of shielded troops, while heroes take normal boss damage', () => {
  const board = new BattleRoster({ soldiers: [], carts: { ally: { x:360,y:1440,radius:38,maxHp:200 } } },rng);
  const boss = board.spawnStoryBoss({ troop:'guard',hero:BRAWLER_HERO,x:360,y:800,storyBossForm:1 },{damage:BRAWLER_EPISODE.firstForm.damage});
  // The landing sheet occupies 392 x 204; the damage ellipse covers its visible wings and corners.
  const center={x:360,y:900};
  for(const [x,y] of [[196,0],[-196,0],[0,102],[196,102],[-196,-102]])
    assert.equal(insideBrawlerSlam(center,{x:center.x+x,y:center.y+y}),true);
  const troops = (['guard','lancer','archer','cavalry'] as const).map((troop,i)=>
    board.spawnRecruit({team:'ally',troop,x:280+i*50,y:1000,anchored:true},0));
  for(const unit of troops) { unit.shieldUntil=100; unit.airborne=false; }
  const slam=new BrawlerSlam(); slam.begin(0); slam.prepare(boss,BRAWLER_SLAM.first,board,()=>0);
  const cast=slam.cast!; const hits:Damage[]=[]; slam.resolve(boss,cast.hitsAt,board,hits);
  applyDamage(hits,[],[],[],cast.hitsAt,rng);
  assert.ok(troops.every(unit=>unit.hp===0), JSON.stringify({ cast, troops: troops.map(u=>({x:u.x,y:u.y,hp:u.hp,max:u.maxHp})), hits: hits.map(h=>h.target.id) }));
  assert.equal(BRAWLER_EPISODE.firstForm.damage,110);
});

test('boss fist defeats a shielded guard at real contact without increasing a recruited fighters damage', () => {
  const board = new BattleRoster({ soldiers: [], carts: { ally: { x:360,y:1440,radius:38,maxHp:200 } } },rng);
  const boss=board.spawnStoryBoss({troop:'guard',hero:BRAWLER_HERO,x:360,y:800,storyBossForm:1},{damage:BRAWLER_EPISODE.firstForm.damage});
  const target=board.spawnRecruit({team:'ally',troop:'guard',x:360,y:925},0); target.shieldUntil=100;
  const fist=releaseBrawlerFist(boss,target,0,{dirX:0,dirY:1}), hits:Damage[]=[];
  advanceBrawlerFists([fist],board,fist.arrivesAt,hits);
  assert.equal(hits[0].amount,BRAWLER_BOSS_TROOP_DAMAGE);
  applyDamage(hits,[],[],[],fist.arrivesAt,rng); assert.equal(target.hp,0);
});

test('real story combat completes three punches then jumps back without extra attacks', () => {
  const c = new StoryCombat([], rng, true, BRAWLER_EPISODE, []); stayOut(c);
  tick(c, c.deploymentTime); c['spawnBoss'](1, c.elapsed);
  const target = c['roster'].spawnRecruit({ troop:'guard', x:360, y:1000, team:'ally', anchored:true }, c.elapsed, undefined, {maxHp:5000});
  target.readyAt=Infinity;
  let last: number | undefined, punches=0, landed=false, returned=false;
  for (let i=0;i<20/COMBAT_STEP;i++) {
    c.step(); const boss=c.boss!;
    if (boss.brawlerPunchAt !== undefined && boss.brawlerPunchAt !== last) { last=boss.brawlerPunchAt; punches++; }
    if (c.brawlerSlam?.returning) { landed=true; assert.equal(punches,3); }
    if (landed && !c.brawlerSlam) { returned=true; assert.deepEqual([boss.x,boss.y],[360,800]); break; }
  }
  assert.equal(returned,true); assert.equal(punches,3); assert.ok(target.hp < 5000);
});

test('five-second leap cooldown permits quick punches while waiting and marks both jumps at takeoff and landing', () => {
  const c = new StoryCombat([], rng, true, BRAWLER_EPISODE, []); stayOut(c);
  tick(c,c.deploymentTime); c['spawnBoss'](1,c.elapsed);
  const target=c['roster'].spawnRecruit({troop:'guard',team:'ally',x:360,y:900,anchored:true},c.elapsed,undefined,{maxHp:50000});
  target.readyAt=Infinity;
  let firstLaunch:number|undefined, secondLaunch:number|undefined, returning=false, returned=false, lastPunch:number|undefined, punches=0, waitingPunches=0;
  const marks=new Set<string>();
  for(let i=0;i<12/COMBAT_STEP;i++){
    c.step(); const boss=c.boss!, cast=c.brawlerSlam;
    for(const effect of c.brawlerJumpEffects) marks.add(`${effect.x.toFixed(1)}:${effect.y.toFixed(1)}:${effect.at.toFixed(3)}`);
    if(cast && !cast.returning && firstLaunch===undefined) firstLaunch=cast.launchAt;
    else if(cast && !cast.returning && returned){secondLaunch=cast.launchAt;break;}
    if(cast?.returning) { returning=true; assert.equal(punches,3); }
    if(returning && !cast) returned=true;
    if(boss.brawlerPunchAt!==undefined && boss.brawlerPunchAt!==lastPunch){
      lastPunch=boss.brawlerPunchAt;
      if(firstLaunch!==undefined && !returning && !cast) punches++;
      if(returned) waitingPunches++;
    }
  }
  assert.equal(returned,true); assert.ok(firstLaunch!==undefined && secondLaunch!==undefined);
  assert.ok(secondLaunch-firstLaunch>=BRAWLER_SLAM.cooldown-1e-6);
  assert.ok(secondLaunch-firstLaunch<BRAWLER_SLAM.cooldown+.1);
  assert.ok(waitingPunches>0,'the boss keeps punching nearby enemies during cooldown');
  assert.ok(marks.size>=4,'attack and return each have takeoff and landing effects');
});

test('slam returns if targets disappear before three punches', () => {
  const board = new BattleRoster({ soldiers: [], carts: { ally: { x: 360, y: 1440, radius: 38, maxHp: 200 } } }, rng);
  const boss = board.spawnStoryBoss({ troop:'guard', hero:BRAWLER_HERO, x:360, y:800, storyBossForm:1 }, { damage:44 });
  const target = board.spawnRecruit({ troop:'guard', x:360, y:1000, team:'ally', anchored:true },0,undefined,{maxHp:500});
  const distant = board.spawnRecruit({ troop:'guard', x:600, y:500, team:'ally', anchored:true },0,undefined,{maxHp:500});
  const slam = new BrawlerSlam(); slam.begin(0); slam.prepare(boss,BRAWLER_SLAM.first,board,()=>0);
  const cast=slam.cast!; slam.resolve(boss,cast.hitsAt,board,[]);
  const time=cast.hitsAt+BRAWLER_SLAM.recover; slam.prepare(boss,time,board,()=>0);
  target.hp=0; assert.ok(distant.hp>0); slam.prepare(boss,time+.1,board,()=>0);
  assert.equal(slam.cast?.returning,true);
  slam.prepare(boss,time+.1+BRAWLER_SLAM.flight,board,()=>0);
  assert.deepEqual([boss.x,boss.y],[360,800]);
});

test('story-two treatment is pauseable, idempotent, and never awards a losing or already recruited run', () => {
  for (const scenario of ['new', 'old', 'loss'] as const) {
    let unlocked = 0;
    const state = new StoryState(BRAWLER_EPISODE, scenario === 'old' ? [BRAWLER_HERO] : [], () => unlocked++, rng);
    state.action('start');
    const c = state.combat; stayOut(c); tick(c, c.deploymentTime);
    c['spawnBoss'](1, c.elapsed);
    c.boss!.hp = 0;
    if (scenario === 'loss') c.carts.ally.hp = 0;
    state.advance(COMBAT_STEP);
    if (scenario === 'loss') { assert.equal(state.phase, 'lost'); assert.equal(unlocked, 0); continue; }
    assert.ok(c.brawlerRescue); assert.equal(state.phase, 'running');
    state.action('pause'); const now = c.elapsed; state.advance(.2);
    assert.equal(c.elapsed, now); assert.equal(unlocked, 0);
    state.action('resume');
    for (let i=0;i<240;i++) state.advance(COMBAT_STEP);
    assert.equal(state.phase, 'won'); assert.equal(unlocked, scenario === 'new' ? 1 : 0);
    assert.equal(state.outcome, scenario === 'new' ? 'recruited' : 'already-recruited');
  }
});

test('the recruited fighter has a real shared melee punch, never a second form or boss slam', () => {
  for (const mode of ['versus','challenge','story'] as const) {
    const bonus = [BRAWLER_HERO];
    const c = mode === 'versus' ? new CombatSimulation(createBattleFormation(rng, null, true, bonus), rng)
      : mode === 'challenge' ? new ChallengeState(rng, true, bonus).combat
      : new StoryState(LAB_EPISODE, bonus, () => {}, rng).combat;
    const roster = c['roster'];
    if ('nextBatchAt' in c) Object.assign(c, { nextBatchAt: Infinity });
    for (const side of Object.values(c.carts)) side.cannon=undefined;
    for (const commander of Object.values(c.commanders ?? {})) {
      commander.nextWaveAt=commander.nextSkillAt=Infinity;
      if (commander.lord) commander.lord.nextHealAt=Infinity;
    }
    assert.ok(roster.recruitGeneral({ id:'hero-brawler-test', team:'ally', x:360,y:870 }, BRAWLER_HERO, 'guard', c.elapsed));
    const close=roster.spawnRecruit({ team:'enemy', troop:'guard', x:360,y:770, anchored:true }, 0, undefined, { maxHp:500 });
    const far=roster.spawnRecruit({ team:'enemy', troop:'guard', x:360,y:580, anchored:true }, 0, undefined, { maxHp:500 });
    close.readyAt=far.readyAt=Infinity;
    for(let i=0;i<Math.ceil((c.deploymentTime+.8)/COMBAT_STEP) && close.hp===500;i++) c.step();
    const fighter=roster.soldiers.find(u=>u.hero===BRAWLER_HERO)!;
    assert.equal(fighter.storyBossForm,undefined);
    assert.equal(fighter.brawlerSlamming,undefined);
    assert.equal(close.hp,500-BRAWLER_PUNCH.damage);
    assert.equal(far.hp,500);
    assert.ok(c.impacts.some(hit=>hit.targetId===close.id && hit.kind==='melee' && hit.brawlerPunch && hit.direction));
    assert.ok(fighter.brawlerPunchAt !== undefined);
    assert.equal(c.swings.filter(swing=>swing.team==='ally').length,0,'no guard sword overlay');
  }
});


test('a normal chapter-two battle plays both skills, pays hit coins, and recruits the boss exactly once', () => {
  let seed = 2, unlocks = 0;
  const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 2 ** 32;
  const state = new StoryState(BRAWLER_EPISODE, [], () => unlocks++, random);
  state.action('start');
  const { combat } = state, shop = combat.progression!;
  const seen = new Set<string>();
  let foundFist = false, foundSlam = false, foundPayout = false;
  for (let i = 0; i < 360 / COMBAT_STEP && state.phase === 'running'; i++) {
    if (shop.cards.length) state.action(HERO_CARD_ACTIONS[Math.max(0, shop.cards.findIndex(card => card.kind === 'recruit'))]);
    else if (shop.emptySlot && shop.coins >= 30) state.action('refresh-heroes');
    else if (shop.canUpgrade && shop.coins >= 50) state.action('upgrade-lord');
    else if (shop.lordLevel === 5 && shop.canRefresh && shop.coins >= 30) state.action('refresh-heroes');
    state.advance(COMBAT_STEP);
    seen.add(combat.stage);
    foundFist ||= combat.impacts.some(hit => hit.team === 'enemy' && hit.brawlerPunch);
    foundSlam ||= combat.impacts.some(hit => hit.team === 'enemy' && hit.groundShatter);
    foundPayout ||= combat.bossHitCoins.some(drop => drop.coins >= 1 && drop.coins <= 2);
  }
  assert.deepEqual([...seen], ['soldiers', 'elites', 'arrival', 'form-one', 'rescue']);
  assert.ok(foundFist && foundSlam && foundPayout);
  assert.equal(state.phase, 'won');
  assert.equal(combat.defeatedEnemies, combat.objectiveCount);
  assert.equal(state.outcome, 'recruited');
  state.advance(5);
  assert.equal(unlocks, 1);
});
