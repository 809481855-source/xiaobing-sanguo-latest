import assert from 'node:assert/strict';
import test from 'node:test';
import { BattleState } from '../src/battle/state.ts';
import { ChallengeState } from '../src/challenge/state.ts';
import { battleLayout } from '../src/battle/layout.ts';
import { progressionLayout } from '../src/battle/progression-hud.ts';

test('auto battle uses normal progression in both combat modes and stops when switched off or paused', () => {
  for (const state of [new BattleState(undefined, () => () => .4, true), new ChallengeState(() => .4, true)]) {
    state.action('start');
    const combat = state.combat;
    combat.autoBattle = true;
    for (let i = 0; i < 20 && !combat.soldiers.some(u => u.team === 'ally' && u.hero); i++) state.advance(.25);
    assert.ok(combat.soldiers.some(u => u.team === 'ally' && u.hero));
    state.action('pause');
    const elapsed = combat.elapsed;
    state.advance(.25);
    assert.equal(combat.elapsed, elapsed);
    state.action('resume');
    combat.autoBattle = false;
    combat.progression!.coins = 100;
    const coins = combat.progression!.coins;
    for (let i = 0; i < 8; i++) state.advance(.25);
    assert.equal(combat.progression!.coins, coins);
  }
});

test('auto button is above refresh and hidden by the card modal', () => {
  const state = new ChallengeState(() => .4, true);
  state.action('start');
  const view = { width: 432, height: 929, dpr: 1 };
  const field = battleLayout(view);
  let layout = progressionLayout(view, field, state.phase, state.combat.progression)!;
  assert.ok(layout.controls.some(c => c.action === 'toggle-auto-battle'));
  assert.ok(layout.autoControl.rect.y + layout.autoControl.rect.h < layout.faces[1].y);
  state.action('refresh-heroes');
  layout = progressionLayout(view, field, state.phase, state.combat.progression)!;
  assert.ok(!layout.controls.some(c => c.action === 'toggle-auto-battle'));
});
import { createBattleFormation } from '../src/battle/combat/formation.ts';
import { CombatSimulation } from '../src/battle/combat/simulation.ts';
import { ChallengeCombat } from '../src/challenge/combat.ts';
import type { SoldierSpawn } from '../src/battle/combat/model.ts';

const casterSpawn: SoldierSpawn = { id: 'auto-cao', hero: 'hero-cao-cao', team: 'ally', troop: 'cavalry', x: 360, y: 1100 };
class AutoChallenge extends ChallengeCombat {
  constructor() {
    super([], () => .5);
    assert.ok(this.roster.recruitGeneral(casterSpawn, casterSpawn.hero!, casterSpawn.troop, 0));
  }
}

test('auto ultimate uses normal readiness and casting rules in versus and challenge', () => {
  const setup = createBattleFormation(() => .5);
  const versus = new CombatSimulation({ ...setup, soldiers: [casterSpawn], deploymentTime: 0 }, () => .5);
  for (const combat of [versus, new AutoChallenge()]) {
    for (let i = 0; i < 90; i++) combat.step();
    const hero = combat.soldiers.find(unit => unit.id === 'auto-cao')!;
    assert.ok(hero?.heroUltimate);
    hero.entry = undefined;
    hero.heroUltimate.cooldownReadyAt = combat.elapsed;
    combat.step();
    assert.equal(hero.heroUltimate.cast, undefined, 'manual mode must not cast');
    combat.autoBattle = true;
    combat.step();
    assert.ok(hero.heroUltimate.cast, 'auto mode casts when ready');
    assert.equal(hero.heroUltimate.hits, 0);
  }
});

import { drawAutoBattleButton, drawAutoBattlePressFeedback } from '../src/battle/progression-hud.ts';

test('auto battle icon has a white black-outlined label below the circle and a circular pressed face', () => {
  const calls: Array<{ kind: string; value?: string; color?: string; x?: number; y?: number; radius?: number }> = [];
  const noop = () => {};
  const ctx = new Proxy({
    fillStyle: '', strokeStyle: '',
    arc(x: number, y: number, radius: number) { calls.push({ kind: 'arc', x, y, radius }); },
    strokeText(value: string, x: number, y: number) { calls.push({ kind: 'strokeText', value, x, y, color: this.strokeStyle }); },
    fillText(value: string, x: number, y: number) { calls.push({ kind: 'fillText', value, x, y, color: this.fillStyle }); },
    fill() { calls.push({ kind: 'fill', color: this.fillStyle }); },
  }, { get: (target, key) => Reflect.get(target, key) ?? noop }) as unknown as CanvasRenderingContext2D;
  const rect = { x: 10, y: 20, w: 48, h: 48 };
  drawAutoBattleButton(ctx, rect, false);
  const outlined = calls.find(c => c.kind === 'strokeText' && c.value === '\u81ea\u52a8');
  const white = calls.find(c => c.kind === 'fillText' && c.value === '\u81ea\u52a8');
  assert.equal(outlined?.color, '#000');
  assert.equal(white?.color, '#fff');
  assert.equal(white?.x, rect.x + rect.w / 2);
  assert.ok(white!.y! > rect.y + rect.h / 2 + 48 * .7 * .38);
  calls.length = 0;
  drawAutoBattlePressFeedback(ctx, rect);
  assert.ok(calls.some(c => c.kind === 'arc' && c.radius === 48 * .7 * .38));
  assert.ok(calls.some(c => c.kind === 'fill' && c.color === 'rgba(47,25,13,.30)'));
});

test('only the auto icon arrows rotate around the center; A, label and button rim remain upright', () => {
  const rect={x:10,y:20,w:48,h:48};
  const render=(time:number,enabled:boolean)=>{
    let angle=0;const stack:number[]=[], rotates:number[]=[], arcs:number[]=[], letters:Record<string,number>={};
    const noop=()=>{};
    const ctx=new Proxy({
      save(){stack.push(angle)},restore(){angle=stack.pop()!},
      rotate(value:number){angle+=value;rotates.push(value)},translate:noop,
      arc(){arcs.push(angle)},fillText(text:string){letters[text]=angle},strokeText:noop,
    },{get:(target,key)=>key in target?Reflect.get(target,key):noop}) as unknown as CanvasRenderingContext2D;
    drawAutoBattleButton(ctx,rect,enabled,time);
    return {rotates,arcs,letters,angle};
  };
  const start=render(0,true),quarter=render(.6,true),half=render(1.2,true),loop=render(2.4,true);
  assert.equal(start.rotates.length,0); assert.equal(loop.rotates.length,0);
  assert.ok(Math.abs(quarter.rotates[0]-Math.PI/2)<1e-8);
  assert.ok(Math.abs(half.rotates[0]-Math.PI)<1e-8);
  assert.deepEqual(quarter.arcs.slice(0,3),[0,0,0]);
  assert.ok(quarter.arcs.slice(3).every(a=>Math.abs(a-Math.PI/2)<1e-8));
  assert.equal(quarter.letters.A,0); assert.equal(quarter.letters['\u81ea\u52a8'],0); assert.equal(quarter.angle,0);
  assert.deepEqual(render(.6,true),quarter,'a fixed combat time yields the same paused pose');
  const disabled=render(0,false);
  for(const time of [.6,1.2,2.4,9.7]) {
    assert.deepEqual(render(time,false),disabled,'disabled icon stays still at every combat time');
  }
  assert.equal(disabled.rotates.length,0);
  assert.equal(disabled.letters.A,0); assert.equal(disabled.letters['\u81ea\u52a8'],0);
});
