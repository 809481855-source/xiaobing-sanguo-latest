import assert from 'node:assert/strict';
import test from 'node:test';
import { BattleState } from '../src/battle/state.ts';
import { ChallengeState } from '../src/challenge/state.ts';
import { StoryState, LAB_EPISODE } from '../src/story/episode.ts';
import { drawField } from '../src/battle/field.ts';
import { battleLayout } from '../src/battle/layout.ts';
import { COIN_TIME, COIN_FADE_START } from '../src/battle/combat/config.ts';
import { CoinCaptions } from '../src/battle/coin-captions.ts';

const art={"coin-drop":{}};
function observe(){
  const stack=[], text=[], draw=[], style={font:"",fillStyle:"",strokeStyle:"",lineWidth:0,globalAlpha:1,x:0,y:0,scaleX:1,scaleY:1};
  const context={...style,
    save(){stack.push(Object.fromEntries(Object.keys(style).map(k=>[k,this[k]])));},
    restore(){Object.assign(this,stack.pop());},
    translate(x,y){this.x+=x*this.scaleX;this.y+=y*this.scaleY;},
    scale(x,y){this.scaleX*=x;this.scaleY*=y;},
    drawImage(i,...args){if(i===art["coin-drop"])draw.push({x:this.x,y:this.y,size:args[2]*Math.abs(this.scaleY),alpha:this.globalAlpha});},
    strokeText(s,x,y){if(/^\+\d+$/.test(s))text.push({pass:"stroke",s,x:this.x+x*this.scaleX,y:this.y+y*this.scaleY,alpha:this.globalAlpha,c:this.strokeStyle,width:this.lineWidth});},
    fillText(s,x,y){if(/^\+\d+$/.test(s))text.push({pass:"fill",s,x:this.x+x*this.scaleX,y:this.y+y*this.scaleY,alpha:this.globalAlpha,c:this.fillStyle,font:parseFloat(this.font.match(/(\d+)px/)[1])*this.scaleY});},
    createLinearGradient(){return{addColorStop(){}};}
  };
  const ctx=new Proxy(context,{get:(obj,key)=>key in obj?obj[key]:()=>{}});
  return {ctx,text,draw};
}
const modes = [
  ["versus", () => new BattleState(undefined, () => () => .5, true)],
  ["challenge", () => new ChallengeState(() => .5, true)],
  ["story", () => new StoryState(LAB_EPISODE, [], () => {}, () => .5)],
] as const;
for (const [mode, create] of modes) test(`reward captions integrate into ${mode}`, () => {
  const state=create();state.action("start");
  const at=state.debrisTime;
  state.combat.deaths.push(
    {id:"a",team:"enemy",coins:1,at,x:230,y:450},
    {id:"b",team:"enemy",coins:2,at,x:360,y:850},
    {id:"c",team:"enemy",coins:4,at,x:525,y:1100},
    {id:"d",team:"ally",at,x:550,y:1000}
  );
  if (state instanceof StoryState) state.combat.bossHitCoins.push({id:"boss3",x:400,y:650,at,coins:3});
  const view={width:390,height:844,dpr:2};
  const wallet=state.combat.progression.coins;
  const render=(width,height,time)=>{const c=observe();const v={...view,width,height};const s={combat:state.combat,phase:state.phase,elapsed:state.elapsed,debrisTime:time,compactEffects:state.compactEffects};drawField(c.ctx,art,s,battleLayout(v),v);return c;};
  const check=(c,alpha,bossVisible=true)=>{
    const drawn=c.text.filter(t=>t.pass==="fill");
    assert.deepEqual(drawn.map(t=>t.s).sort(),mode === "story" && bossVisible ? ["+1","+2","+3","+4"]:["+1","+2","+4"]);
    for(const t of drawn){
      assert.equal(t.c,"#f9d51c");
      assert.ok(c.text.some(o=>o.pass==="stroke"&&o.s===t.s&&o.x===t.x&&o.y===t.y&&o.c==="#000"&&o.width===2));
      const coin = c.draw.find(d => Math.abs(d.x - t.x) < 1e-6 && d.y > t.y && Math.abs(d.alpha - t.alpha) < 1e-8);
      assert.ok(coin, "caption is centered above an actual coin with the same opacity");
      assert.ok(t.font / coin.size >= .45 && t.font / coin.size <= .7, "font is half-size before the coin squash");
      if(alpha===1)assert.equal(t.alpha,1);else assert.ok(t.alpha<1&&t.alpha>0);
    }
  };
  check(render(390,844,at+.3),1);
  check(render(270,600,at+1.8),1,false);
  check(render(390,844,at+COIN_FADE_START+.15),.5,false);
  assert.equal(render(390,844,at+COIN_TIME).text.length,0);
  assert.equal(state.combat.progression.coins,wallet);
});

test("dense stacks use vertically separated positions and never drift sideways",()=>{
  const {ctx,text}=observe();
  const labels=new CoinCaptions();
  for(const amount of [1,2,3,4])labels.observe({coins:amount},{x:200,y:220,size:32,alpha:1});
  labels.draw(ctx,{x:0,y:0,w:400,h:600});
  assert.equal(text.length,6);
  const draws=text.filter(t=>t.pass==="fill");
  assert.ok(draws.every(t=>t.x===200));
  assert.ok(draws[0].y-draws[1].y>=20&&draws[1].y-draws[2].y>=20);
});

test("visual-only fallback coins do not invent a caption",()=>{
  const state=new BattleState();state.action("start");
  state.combat.deaths.push({id:"preview",team:"enemy",x:300,y:700,at:0});
  const c=observe();const view={width:390,height:844,dpr:1};
  drawField(c.ctx,art,state,battleLayout(view),view);
  assert.ok(c.draw.length>0);
  assert.equal(c.text.length,0);
});


test("pausing gameplay freezes caption and sprite together",()=>{
  const s=new ChallengeState(()=>.5,true);
  s.action("start");
  s.combat.deaths.push({id:"paused",team:"enemy",x:350,y:850,at:s.debrisTime,coins:2});
  s.advance(.25);
  s.action("pause");
  const view={width:390,height:844,dpr:2};
  const draw=()=>{const c=observe();drawField(c.ctx,art,s,battleLayout(view),view);return {coins:c.draw,text:c.text};};
  const before=draw();
  assert.equal(before.text.length,2);
  s.advance(.25);
  assert.deepEqual(draw(),before);
  s.action("resume");
  s.advance(.25);
  assert.notDeepEqual(draw(),before);
});

