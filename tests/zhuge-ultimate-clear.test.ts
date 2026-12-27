import test from 'node:test';
import assert from 'node:assert/strict';
import { drawZhugeUltimate, zhugeUltimatePose } from '../src/battle/zhuge-ultimate-fx.ts';
import { ZHUGE_ULTIMATE as z } from '../src/battle/combat/zhuge-liang-ultimate.ts';
import { HERO_ULTIMATE_IMAGES } from '../src/battle/resources/hero-ultimates.ts';
import { access } from 'node:fs/promises';

const aim={origin:{x:280,y:980},air:{x:360,y:650},target:{x:440,y:550}};
const images={legacy:{} as CanvasImageSource,body:{} as CanvasImageSource,rings:{} as CanvasImageSource,air:{} as CanvasImageSource};
function draw(t:number, state=aim, complete=true) {
 const draws:{img:CanvasImageSource; args:number[]}[]=[];
 const ctx=new Proxy({globalAlpha:1,drawImage(img:CanvasImageSource,...args:number[]){draws.push({img,args})}},
   {get:(o,k)=>Reflect.get(o,k)??(()=>{})}) as unknown as CanvasRenderingContext2D;
 const pose=drawZhugeUltimate(ctx,images.legacy,state,t,complete?images:{body:images.body});
 return {draws,pose};
}
test('reviewed native-resolution resources are registered, independent and present',async()=>{
 for(const [key,path] of [['zhugeBodyClear','assets/battle/vfx/ultimate-zhuge-body-clear.webp'],['zhugeRings','assets/battle/vfx/ultimate-zhuge-rings.webp'],['zhugeRingsAir','assets/battle/vfx/ultimate-zhuge-rings-air.webp']] as const) {
  assert.ok(HERO_ULTIMATE_IMAGES.some(([k,p])=>k===key && p===path));await access(new URL('../'+path,import.meta.url));
 }
});
test('clear cast uses body, reviewed rings and high-resolution lightning, not old blurred sheet',()=>{
 const opening=draw(.1), charge=draw(.95), lightning=draw(1.2), flight=draw(1.6);
 assert.equal(opening.draws[0].img,images.body);
 assert.ok(charge.draws.some(d=>d.img===images.rings));
 const bolt=lightning.draws.find(d=>d.img===images.air);assert.ok(bolt);assert.equal(bolt.args[2],261);assert.equal(bolt.args[3],208);
 assert.ok(flight.draws.some(d=>d.img===images.rings));assert.equal(flight.pose.visibleBody,false);
 for(const result of [opening,charge,lightning,flight])assert.ok(result.draws.every(d=>d.img!==images.legacy));
});
test('clear impact occurs only after confirmed hit; returning and missing clear images remain safe',()=>{
 assert.equal(draw(z.impact+.04).draws.length,0,'no unconfirmed impact');
 assert.ok(draw(z.impact+.04,{...aim,impacted:true}).draws.some(d=>d.img===images.rings));
 assert.ok(draw(z.returnStart+.05,{...aim,impacted:true}).draws.some(d=>d.img===images.rings));
 assert.deepEqual(draw(z.end-.01,{...aim,impacted:true}).pose.foot,{...aim.origin});
 assert.ok(draw(1.2,aim,false).draws.some(d=>d.img===images.legacy),'fallback on incomplete asset load');
});



test('separate top-layer overlay anchor matches clear and fallback draw positions throughout the cast',()=>{
 for(const t of [0,.2,.75,1.15,1.6,1.84,2.2,2.54,2.8]) {
  const state={...aim,...(t>=z.impact?{impacted:true}:{})};
  assert.deepEqual(zhugeUltimatePose(state,t),draw(t,state,true).pose);
  assert.deepEqual(zhugeUltimatePose(state,t),draw(t,state,false).pose);
 }
});
