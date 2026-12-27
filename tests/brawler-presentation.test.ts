import test from 'node:test';
import assert from 'node:assert/strict';
import { brawlerDamageFlash, brawlerIdleScale } from '../src/battle/brawler-presentation.ts';
import type { Impact } from '../src/battle/combat/model.ts';

test('continuous boss hits pulse briefly with transparent red and never remain solid',()=>{
  const hits:Impact[]=Array.from({length:120},(_,i)=>({kind:'arrow',target:'soldier',targetId:'boss',team:'ally',x:0,y:0,damage:1,at:i/60}));
  let flashes=0, clear=0;
  for(let i=0;i<100;i++) {
    const flash=brawlerDamageFlash(hits,'boss',.2+i/60);
    if(flash){flashes++;assert.equal(flash.tone,'red');assert.ok(flash.opacity<=.34);} else clear++;
  }
  assert.ok(flashes>15 && clear>40, JSON.stringify({flashes,clear}));
  assert.equal(brawlerDamageFlash(hits,'other',1),undefined);
});

test('idle breathing is subtle, periodic and does not depend on wall clock',()=>{
  assert.deepEqual(brawlerIdleScale(0),brawlerIdleScale(1.35));
  assert.notDeepEqual(brawlerIdleScale(0),brawlerIdleScale(.3375));
  for(let t=0;t<2;t+=.1){const s=brawlerIdleScale(t); assert.ok(s.x>=.988&&s.x<=1.012&&s.y>=.988&&s.y<=1.012);}
});
