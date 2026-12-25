import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { COMBAT_STEP } from '../src/battle/combat/config.ts';
import { applyDamage, hitY } from '../src/battle/combat/damage.ts';
import type { Damage, Pos, Soldier } from '../src/battle/combat/model.ts';
import { BattleRoster } from '../src/battle/combat/roster.ts';
import { crushContact, SCIENTIST_CRUSH as C, ScientistCrush, scientistCrushArea, scientistCrushWidthScale } from '../src/battle/combat/scientist-crush.ts';
import { drawScientistCrush, SCIENTIST_CRUSH_ATLAS } from '../src/battle/scientist-crush-fx.ts';
import { scientistThrowHand } from '../src/battle/scientist-throw.ts';
import { scientistAimOrb } from '../src/battle/scientist-anatomy.ts';
import { RUNTIME_RESOURCES } from '../src/resources.ts';
import { PORTAL_ART } from '../src/story/assets.ts';
import { BATTLE_FORMATION } from './fixtures/battle.ts';

function fixture() {
  const roster = new BattleRoster({ ...BATTLE_FORMATION, generalInterval: undefined, playerProgression: false, soldiers: [
    { id:'hero', team:'ally', hero:'hero-guan-yu', troop:'guard', x: 360, y:1110 },
    { id:'screen', team:'ally', troop:'guard', x: 590, y:1000 },
    { id:'side', team:'ally', troop:'guard', x: 590, y:1090 },
    { id:'out', team:'ally', troop:'guard', x: 620, y:1090 },
    { id:'friend', team:'enemy', troop:'guard', x: 360, y:950 },
  ] });
  const u = (id: string) => roster.entities.get(id) as Soldier;
  const boss = roster.spawnRecruit({ team:'enemy', troop:'archer', storyBossForm:1, anchored:true, x:360, y:800 }, 0, undefined, { radius:31, damage:32 });
  const clock = new ScientistCrush(); clock.beginForm(0);
  const fire = () => {
    clock.prepare(boss, C.first, roster);
    assert.ok(boss.scientistCrush && !clock.flight);
    clock.prepare(boss, C.first+C.windup-.01, roster);
    assert.equal(clock.flight, undefined);
    clock.prepare(boss, C.first+C.windup, roster);
    return clock.flight!;
  };
  return { roster, boss, u, clock, fire };
}

const setTorso = (u: Soldier, p: Pos) => { u.x = p.x; u.y = p.y + (u.y-hitY(u)); };

test('locks a hero, fires exactly from the throwing fingertips and explodes once on first body contact', () => {
  const { roster, boss, u, clock, fire } = fixture();
  const flight = fire();
  assert.equal(boss.scientistCrush?.targetId,'hero');
  assert.deepEqual(flight.origin,scientistThrowHand(1, { dirX:boss.aimX,dirY:boss.aimY },boss,3));
  const at = (d: number, side=0) => ({ x:flight.origin.x+flight.dirX*d+flight.dirY*side,y:flight.origin.y+flight.dirY*d-flight.dirX*side });
  setTorso(u('screen'),at(143)); setTorso(u('side'),at(146,55)); setTorso(u('out'),at(147,152)); setTorso(u('friend'),at(146,12));
  const cartHp=roster.carts.ally.hp;
  const damage: Damage[]=[];
  for (let k=0;k<25 && !clock.burst;k++) clock.advance(damage,flight.at+k*COMBAT_STEP,roster);
  assert.ok(clock.burst && flight.end?.contact);
  assert.ok(Math.abs(flight.distance-(143-u('screen').radius-C.headRadius))<1e-6);
  const p=at(flight.distance);
  assert.deepEqual({ x:clock.burst.x,y:clock.burst.y },p);
  assert.deepEqual(damage.map(d=>d.target.id),['screen','side']);
  assert.ok(damage.every(d=>d.kind==='scientist-crush' && d.amount===32));
  applyDamage(damage,[],[],[],clock.burst.at,()=>.5);
  assert.equal(roster.carts.ally.hp,cartHp);
  const count=damage.length;
  clock.advance(damage,clock.burst.at+COMBAT_STEP,roster);
  assert.equal(damage.length,count);
});

test('the launch is a fixed ray; missing or a forecast-dead target never produces a fake blast', () => {
  const { roster, u, clock, fire } = fixture();
  const flight=fire();
  u('hero').hp=0;
  for (const id of ['screen','side','out']) u(id).hp=0;
  clock.advance([],flight.at+.6,roster);
  assert.ok(flight.distance>0 && !flight.end);
  clock.advance([],flight.at+2,roster);
  assert.equal(flight.end?.contact,false);
  assert.equal(clock.burst,undefined);
  clock.advance([],flight.at+2+C.wakeLife+.01,roster);
  assert.equal(clock.flight,undefined);
  const again=fixture();const s=again.fire();
  setTorso(again.u('screen'),{x:s.origin.x+s.dirX*60,y:s.origin.y+s.dirY*60});
  again.clock.advance([{target:again.u('screen'),kind:'arrow',team:'enemy',amount:9999}],s.at+.13,again.roster);
  assert.equal(again.clock.burst,undefined);
});

test('upward aim uses the northwest orb, and full segment plus fitted ellipse cover the right regions', () => {
  const { roster,boss,u,fire }=fixture();
  u('hero').x=295;u('hero').y=735;
  const flight=fire();
  assert.ok(flight.origin.x<boss.x && flight.origin.y<boss.y);
  assert.ok(flight.dirY<0, 'the real orb points from the hand toward the upward contact');
  assert.ok(Math.abs(boss.scientistCrush!.aim.dirY+Math.SQRT1_2)<1e-9);
  assert.equal(crushContact({x:0,y:0},{dirX:1,dirY:0},150,{x:78,y:0},2),57);
  assert.equal(crushContact({x:0,y:0},{dirX:1,dirY:0},150,{x:78,y:22},2),Infinity);
  const edge={x:75,y:900};
  assert.ok(scientistCrushWidthScale(edge)<1);
  assert.equal(scientistCrushArea(edge,{x:75+C.radiusX,y:900}),false);
  assert.equal(scientistCrushArea(edge,{x:75,y:900+C.radiusY}),true);
  assert.equal(roster.carts.ally.team,'ally');
});

test('story-only texture strips register all three parts and show new burst frames without clip calls', async () => {
  const names={ cast:PORTAL_ART.crushCast, wake:PORTAL_ART.crushWake, burst:PORTAL_ART.crushBurst };
  for (const [key,path] of Object.entries(names)) {
    const raw=await readFile(path);
    const k=key as keyof typeof names;
    assert.equal(raw[25],6);
    assert.equal(raw.readUInt32BE(16),SCIENTIST_CRUSH_ATLAS[k].cell*SCIENTIST_CRUSH_ATLAS[k].cols);
    assert.ok(RUNTIME_RESOURCES.some(r=>r.path===path && r.group==='story'));
  }
  const art={ cast:{},wake:{},burst:{} } as Parameters<typeof drawScientistCrush>[1], seen=new Set<string>();
  const ctx=new Proxy({ drawImage(img:CanvasImageSource,x:number,y:number) { if(img===art.burst) seen.add(`${x},${y}`); },
    clip() { assert.fail('crush overlays must not be clipped'); } }, {get:(o,k)=>Reflect.get(o,k)??(()=>{})}) as unknown as CanvasRenderingContext2D;
  for (let i=0;i<57;i++) drawScientistCrush(ctx,art,{burst:{x:66,y:1060,at:0}},i/60,false);
  assert.ok(seen.size>50);
});
