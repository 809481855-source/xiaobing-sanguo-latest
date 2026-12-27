import test from 'node:test';
import assert from 'node:assert/strict';
import { drawCaoWave, drawCaoCharge, caoChargeTip, caoWindupColumn, caoUltimateMaskAlpha } from '../src/battle/cao-ultimate-fx.ts';
import { drawGuanYuFlight } from '../src/battle/guan-yu-normal-fx.ts';
import { ATTACK_DIRECTIONS } from '../src/battle/directional-actor.ts';
import { CAO_ULTIMATE, caoWeaponSocket } from '../src/battle/combat/cao-cao-ultimate.ts';

function capture() {
  const draws: number[][] = [], translations: number[][] = [];
  const ctx = new Proxy({drawImage(_image: CanvasImageSource, ...args:number[]){draws.push(args)},translate(x:number,y:number){translations.push([x,y])}},
    {get:(obj,key)=>Reflect.get(obj,key) ?? (()=>{})}) as unknown as CanvasRenderingContext2D;
  return {ctx,draws,translations};
}
test('Cao release blade and electric grow uniformly from the weapon, retaining full flight size',()=>{
  const wave = {origin:{x:400,y:600},dirX:1,dirY:0,facing:'east' as const,startedAt:10,sourceHeroId:'cao'};
  const widths:number[]=[];
  for(const age of [0,.09,.18,.4]) {
    const {ctx,draws,translations}=capture(); drawCaoWave(ctx,{} as CanvasImageSource,wave,10+age);
    widths.push(draws[0][6]);
    assert.equal(draws[0][6]/draws[0][7],CAO_ULTIMATE.width/CAO_ULTIMATE.height);
    assert.equal(draws[1][6],draws[0][6]);
    if(!age) {
      const left=translations[0][0]+translations[1][0]+draws[0][4];
      assert.ok(Math.abs(left-wave.origin.x)<1e-8,'tail starts at weapon socket');
    }
  }
  assert.ok(widths[0]<widths[1] && widths[1]<widths[2]);
  assert.ok(Math.abs(widths[2]-CAO_ULTIMATE.width)<1e-8);
  assert.equal(widths[3],CAO_ULTIMATE.width);
});
for (const stage of ['small','big'] as const) test(`Guan ${stage} flight grows from hand-aligned pivot without stretching`,()=>{
  const sizes:number[]=[];
  for(const age of [0,.07,.14,.4]) {
    const {ctx,draws}=capture();
    drawGuanYuFlight(ctx,{} as CanvasImageSource,stage,{x:100,y:300,dirX:0,dirY:-1},age*1000,1000,1,false);
    const body=draws.at(-1)!; sizes.push(body[6]); assert.equal(body[6],body[7]);
  }
  assert.ok(sizes[0]<sizes[1] && sizes[1]<sizes[2]);
  assert.equal(sizes[2],sizes[3]);
});


test('Cao compact charge is pinned to each windup sword and only moves to the release socket with pose 2', () => {
  const foot={x:360,y:900}, art={} as CanvasImageSource;
  assert.equal(caoWindupColumn(.13),0); assert.equal(caoWindupColumn(.14),1);
  assert.equal(caoWindupColumn(.77),1); assert.equal(caoWindupColumn(.78),2);
  for(const facing of ATTACK_DIRECTIONS) {
    const aim={facing,dirX:1,dirY:0};
    const {ctx,draws,translations}=capture(); drawCaoCharge(ctx,art,foot,aim,.5/CAO_ULTIMATE.charge);
    const tip=caoChargeTip(foot,facing,.5);
    assert.deepEqual(translations[0],[tip.x,tip.y]);
    assert.ok(draws[0][6]>=18 && draws[0][6]<=30, 'glint stays compact');
    assert.deepEqual(caoChargeTip(foot,facing,.8),caoWeaponSocket(foot,facing,true));
  }
});
test('Cao-only mask fades with battle time, freezes while paused and clears on settlement', () => {
  const key={}; assert.equal(caoUltimateMaskAlpha(key,10,[10],false),0);
  const mid=caoUltimateMaskAlpha(key,10.1,[10],false); assert.ok(mid>0 && mid<.6);
  assert.equal(caoUltimateMaskAlpha(key,10.1,[10],false),mid);
  assert.equal(caoUltimateMaskAlpha(key,10.2,[10],false),.6);
  assert.equal(caoUltimateMaskAlpha(key,10.3,[],true),.6);
  const fading=caoUltimateMaskAlpha(key,10.4,[],false); assert.ok(fading>0 && fading<.6);
  assert.equal(caoUltimateMaskAlpha(key,10.6,[],false),0);
  assert.equal(caoUltimateMaskAlpha(key,11,[11],false,true),0);
});
test('growing blade never trails behind the release socket during its initial expansion', () => {
  const wave={origin:{x:400,y:600},dirX:1,dirY:0,facing:'east' as const,startedAt:10,sourceHeroId:'cao'};
  for(const age of [0,.016,.04,.08,.12,.18]) {
    const {ctx,draws,translations}=capture();drawCaoWave(ctx,{} as CanvasImageSource,wave,10+age);
    const tail=translations[0][0]+translations[1][0]+draws[0][4];
    assert.ok(tail>=wave.origin.x-1e-8, `tail behind weapon at ${age}`);
  }
});
