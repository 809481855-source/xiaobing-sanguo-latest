import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { COMBAT_STEP } from '../src/battle/combat/config.ts';
import type { HeroSprite } from '../src/battle/catalog.ts';
import type { Projectile } from '../src/battle/combat/model.ts';
import { SCIENTIST_RIFT as R } from '../src/battle/combat/scientist-rift.ts';
import { SCIENTIST_RIFT_ATLAS, drawScientistRift } from '../src/battle/scientist-rift-fx.ts';
import { scientistOrbAt } from '../src/battle/scientist-anatomy.ts';
import { LAB_EPISODE, StoryCombat, StoryState } from '../src/story/episode.ts';
import { PORTAL_ART } from '../src/story/assets.ts';
import { RUNTIME_RESOURCES } from '../src/resources.ts';
import { wechatAssetPackage } from '../src/platform/wechat-package.ts';

class Stage extends StoryCombat {
  constructor(form: 1 | 2 = 2) {
    super([], () => .5, false, LAB_EPISODE, []);
    Reflect.get(this, 'spawnBoss').call(this, form, this.elapsed);
    Reflect.set(Reflect.get(this, 'blink'), 'readyAt', Infinity);
    Reflect.set(this.scientistCrush, 'readyAt', Infinity);
    this.boss!.readyAt = Infinity;
    this.carts.ally.cannon = undefined;
    if (this.commanders?.ally.lord) {
      this.commanders.ally.lord.nextHealAt = Infinity;
    }
  }
  hero(id: string, hero: HeroSprite, x: number, y: number) {
    assert.ok(this.roster.recruitGeneral({ team:'ally', id, x, y }, hero, 'guard', this.elapsed));
    const unit=this.soldiers.find(u=>u.id===id)!;
    unit.readyAt=Infinity;
    return unit;
  }
  troop(team: 'ally' | 'enemy', airborne = false) {
    const unit=this.roster.spawnRecruit({ team, troop:'guard', anchored:true, x:570, y:940, airborne }, this.elapsed, undefined, { elite:team==='enemy' });
    unit.readyAt=Infinity;
    return unit;
  }
  has(id: string) { return this.roster.entities.has(id); }
}

function until(c: Stage, predicate: () => boolean, ticks = 1600) {
  for (let i=0;i<ticks&&!predicate();i++) c.step();
  assert.ok(predicate(), `condition not reached at ${c.elapsed}s`);
}
const near = (a: number, b: number) => assert.ok(Math.abs(a-b)<1e-7, `${a} != ${b}`);

function wave(team: 'ally' | 'enemy', targetId: string, sourceHeroId?: string): Projectile {
  return { x:340, y:975, kind: sourceHeroId ? 'wave' : 'arrow', dirX:0, dirY:-1, team,
    targetId, speed:500, damage:200, sourceHeroId };
}

test('phase two alone summons from the real south-facing orb and keeps both seam and 10-second clock fixed', () => {
  const first=new Stage(1);
  first.hero('hero','hero-guan-yu',360,1045);
  for(let i=0;i<850;i++) first.step();
  assert.equal(first.scientistRift.busy,false);

  const c=new Stage(), g=c.hero('g','hero-guan-yu',264,1045), z=c.hero('z','hero-zhang-fei',370,963);
  const troops=[c.troop('ally'),c.troop('enemy',true)];
  until(c,()=>!!c.scientistRift.cast);
  const cast=c.scientistRift.cast!;
  near(cast.at,R.first);
  assert.deepEqual(cast.orb,scientistOrbAt(2,0,c.boss!));
  assert.deepEqual(cast.center,{ x:c.boss!.x, y:c.boss!.y+R.forward });
  assert.equal(c.boss!.riftChanneling,true);
  assert.ok(troops.every(u=>c.has(u.id)),'does not absorb during windup');
  while (c.elapsed+COMBAT_STEP < cast.at+R.windup-1e-8) c.step();
  const shot=wave('ally',c.boss!.id,g.id), arrow=wave('enemy',z.id), enemy=wave('enemy',z.id,'enemy-hero');
  arrow.speed=0; enemy.speed=0;
  c.projectiles.push(shot,arrow,enemy);
  c.tornadoes.push({ x:360,y:870,originX:360,originY:930,startedAt:c.elapsed,updatedAt:c.elapsed,direction:1,hitAt:new Map() });
  z.thunderCast={ startedAt:c.elapsed-.2,until:c.elapsed+1,nextPulseAt:c.elapsed,targets:[c.boss!.id] };
  g.heroUltimate={ required:8,hits:0,cast:{ startedAt:c.elapsed-.1,releaseAt:c.elapsed+COMBAT_STEP } };
  const oldBossHp=c.boss!.hp, cartHp=c.carts.ally.hp;
  c.step();
  const w=c.scientistRift.active!;
  near(w.openAt-cast.at,R.windup);
  near(w.endAt-w.openAt,10);
  assert.deepEqual(w.center,cast.center);
  assert.ok(troops.every(u=>!c.has(u.id)));
  assert.ok(c.scientistRift.intakes.some(i=>i.unit?.airborne && (i.lift??0)>0));
  assert.equal(c.deaths.length,0,'absorbed troops are not kills');
  assert.ok(!c.projectiles.includes(shot) && c.projectiles.includes(arrow) && c.projectiles.includes(enemy));
  assert.equal(z.thunderCast,undefined);
  assert.equal(g.heroUltimate.cast,undefined);
  assert.equal(c.tornadoes.length,0);
  assert.equal(c.boss!.hp,oldBossHp);
  // A newly released basic/chain skill and reinforcements are interrupted too.
  z.anchored=true; z.x=360; z.y=914; z.readyAt=c.elapsed; z.swingAt=c.elapsed;
  const late=c.troop('ally',true);
  const intakes=c.scientistRift.intakes.length;
  c.step();
  assert.ok(!c.has(late.id));
  assert.equal(z.thunderCast,undefined);
  assert.ok(c.scientistRift.intakes.length>=intakes+2);
  z.readyAt=Infinity;
  const hp=[g.hp,z.hp];
  for(let tick=2;tick<600;tick++) c.step();
  assert.ok(c.scientistRift.active);
  assert.equal(c.scientistRift.burst,undefined);
  assert.equal(c.boss!.scientistCrush,undefined);
  assert.equal(c.boss!.scientistCast,undefined);
  assert.deepEqual([g.hp,z.hp],hp);
  c.step();
  near(c.elapsed,w.endAt);
  assert.equal(c.scientistRift.active,undefined);
  assert.deepEqual(c.scientistRift.burst?.center,w.center);
  assert.equal(c.carts.ally.hp,cartHp);
  assert.deepEqual([g.hp,z.hp],hp.map(v=>v-R.damage));
  assert.equal(c.impacts.filter(i=>i.kind==='scientist-rift').length,2);
  c.step();
  assert.deepEqual([g.hp,z.hp],hp.map(v=>v-R.damage));
});

test('pause freezes the battle clock and killing phase two cancels an unspent rift', () => {
  const c=new Stage(); c.hero('g','hero-guan-yu',360,1020);
  const state=new StoryState(LAB_EPISODE, [], () => {}, () => .5);
  state.action('start'); state.combat=c;
  until(c,()=>!!c.scientistRift.active);
  const now=c.elapsed, active=c.scientistRift.active;
  state.action('pause'); state.advance(.5);
  assert.equal(c.elapsed,now); assert.equal(c.scientistRift.active,active);
  state.action('resume');
  c.boss!.hp=0; state.advance(.100);
  assert.equal(c.result,'won'); assert.equal(c.scientistRift.active,undefined);
  assert.ok(c.impacts.every(hit=>hit.kind!=='scientist-rift'));
});

test('runtime uses lossless story-only atlases and keeps the draw rectangle identical across all light frames', async () => {
  for(const path of [PORTAL_ART.riftLoop,PORTAL_ART.riftCast]) {
    assert.deepEqual(RUNTIME_RESOURCES.find(x=>x.path===path),{path,mime:'image/webp',group:'story'});
    assert.equal(wechatAssetPackage(path),'story-assets');
    const bytes=await readFile(new URL('../'+path,import.meta.url));
    assert.equal(bytes.toString('ascii',0,4),'RIFF');
    assert.equal(bytes.toString('ascii',12,16),'VP8L');
  }
  const calls: unknown[][]=[];
  const ctx={ drawImage:(...args: unknown[])=>calls.push(args) } as unknown as CanvasRenderingContext2D;
  const visual={ active:{ at:0,openAt:1,endAt:11,center:{x:360,y:855},orb:{x:335,y:711} },intakes:[] };
  for(let i=0;i<60;i++) drawScientistRift(ctx,{scientistRift:{loop:{},cast:{}}} as Parameters<typeof drawScientistRift>[1],visual,1+i/60,true);
  assert.equal(calls.length,60);
  assert.equal(new Set(calls.map(a=>JSON.stringify(a.slice(5)))).size,1);
  assert.equal(new Set(calls.map(a=>JSON.stringify(a.slice(1,5)))).size,60);
  assert.equal(SCIENTIST_RIFT_ATLAS.loop.fps,60);
});

