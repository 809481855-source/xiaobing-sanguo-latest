import test from 'node:test';
import assert from 'node:assert/strict';
import { layoutDamagePopups } from '../src/battle/battle-ui.ts';
import type { Impact } from '../src/battle/combat/model.ts';
import type { Rect } from '../src/battle/layout.ts';

const overlap = (a:Rect,b:Rect) => a.x < b.x+b.w && a.x+a.w > b.x && a.y < b.y+b.h && a.y+a.h > b.y;
const noop=()=>{};
const ctx=new Proxy({measureText:()=>({width:30,actualBoundingBoxAscent:10,actualBoundingBoxDescent:5})},
  {get:(target,key)=>Reflect.get(target,key) ?? noop}) as unknown as CanvasRenderingContext2D;

test('dense boss and nearby soldier damage numbers never overlap the protected moving body',()=>{
  for (const x of [80,360,640]) for (const lift of [0,100]) for (const age of [.01,.08,.3,.7]) {
    const foot=900-lift, body={x:x-85,y:foot-180,w:170,h:188};
    const hits:Impact[]=Array.from({length:30},(_,i)=>({kind:'melee',target:'soldier',targetId:i%2?'boss':'nearby',
      team:'ally',x:x+(i%2?0:30),y:foot-70,at:1,damage:i+1,numberLane:i,critical:i%3===0}));
    const anchors=new Map([['boss',{x,y:foot-180}],['nearby',{x:x+30,y:foot-50}]]);
    const placements=layoutDamagePopups(ctx,{},hits,1+age,anchors,{x:0,y:0,w:720,h:1600},[body]);
    assert.ok(placements.length>0);
    for(const popup of placements) assert.equal(overlap(popup.bounds,body),false,JSON.stringify({x,lift,age,popup:popup.bounds}));
  }
});

test('an impossible protected viewport suppresses the popup rather than covering the boss',()=>{
  const hit:Impact={kind:'melee',target:'soldier',targetId:'boss',team:'ally',x:50,y:50,at:1,damage:4};
  assert.equal(layoutDamagePopups(ctx,{},[hit],1.1,new Map(),{x:0,y:0,w:100,h:100},[{x:0,y:0,w:100,h:100}]).length,0);
});
