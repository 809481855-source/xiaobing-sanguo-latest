import assert from 'node:assert/strict';
import test from 'node:test';
import { BATTLE_FORMATION } from './fixtures/battle.ts';
import { COMBAT_STEP, HIT_TIME, SHELL_IMPACT_TIME } from '../src/battle/combat/config.ts';
import { drawField } from '../src/battle/field.ts';
import { battleLayout } from '../src/battle/layout.ts';
import { BattleState } from '../src/battle/state.ts';
import type { Art } from '../src/battle/art.ts';

const RED_HIT_FILTER = 'brightness(0) saturate(100%) invert(19%) sepia(100%) saturate(7000%) hue-rotate(354deg)';

test('actual hits render red flashes and troop expressions until expiry on both sides', () => {
  const state = new BattleState({
    soldiers: [
      { id: 'ally-troop', team: 'ally', troop: 'guard', x: 200, y: 800, maxHp: 100 },
      { id: 'enemy-troop', team: 'enemy', troop: 'lancer', x: 500, y: 800, maxHp: 100 },
      { id: 'ally-hero', team: 'ally', troop: 'guard', hero: 'hero-guan-yu', x: 100, y: 900, maxHp: 100 },
      { id: 'untouched', team: 'enemy', troop: 'archer', x: 600, y: 600, maxHp: 100 },
    ],
    carts: { ally: { ...BATTLE_FORMATION.carts.ally, cannon: undefined }, enemy: { ...BATTLE_FORMATION.carts.enemy, cannon: undefined } },
  });
  state.action('start');
  for (const soldier of state.combat.soldiers) soldier.readyAt = Infinity;
  const targets = [...state.combat.soldiers.slice(0, 3), state.combat.carts.ally, state.combat.carts.enemy];
  for (const target of targets) state.combat.projectiles.push({
    kind: 'shell', team: target.team === 'ally' ? 'enemy' : 'ally', targetId: target.id,
    x: target.x, y: target.y - (target.kind === 'cart' ? 33 : 37), dirX: 0, dirY: 1, damage: 1, speed: 600,
  });
  state.advance(COMBAT_STEP);
  assert.deepEqual(state.combat.impacts.map(hit => hit.targetId), targets.map(target => target.id));
  assert.deepEqual(targets.map(target => target.hp), targets.map(target => target.maxHp - 1));

  const keys = ['ally-guard', 'enemy-lancer', 'enemy-archer', 'hero-guan-yu', 'cart-ally-chassis', 'cart-enemy-chassis', 'cart-ally-floor'];
  const art = Object.fromEntries(keys.map(key => [key, { key }])) as unknown as Art;
  const draws: { key: string; filter: string; alpha: number }[] = [];
  const fills: string[] = [];
  const stack: { filter: string; fillStyle: string; globalAlpha: number }[] = [];
  const context = {
    filter: 'none', fillStyle: '', globalAlpha: 1,
    save() { stack.push({ filter: this.filter, fillStyle: this.fillStyle, globalAlpha: this.globalAlpha }); },
    restore() { Object.assign(this, stack.pop()); },
    drawImage(image: { key: string }) { if (image.key) draws.push({ key: image.key, filter: this.filter, alpha: this.globalAlpha }); },
    fill() { fills.push(this.fillStyle); },
    createLinearGradient: () => ({ addColorStop() {} }),
  };
  const ctx = new Proxy(context, { get: (target, key) => key in target ? Reflect.get(target, key) : () => {} }) as unknown as CanvasRenderingContext2D;
  const view = { width: 390, height: 844, dpr: 1 };
  const draw = () => { draws.length = 0; fills.length = 0; drawField(ctx, art, state, battleLayout(view), view); };
  draw();
  for (const key of ['ally-guard', 'hero-guan-yu', 'cart-ally-chassis', 'enemy-lancer', 'cart-enemy-chassis']) {
    const layers = draws.filter(item => item.key === key);
    assert.equal(layers.length, 2);
    assert.equal(layers[0].filter, 'none');
    assert.equal(layers[1].filter, RED_HIT_FILTER);
    assert.ok(Math.abs(layers[1].alpha - layers[0].alpha * .6) < 1e-10);
  }
  assert.equal(draws.find(item => item.key === 'enemy-archer')!.filter, 'none');
  assert.deepEqual(draws.filter(item => item.key === 'cart-ally-floor').map(item => item.filter), ['none']);
  assert.equal(fills.filter(color => color === '#ff7890').length, 2);
  state.action('pause');
  state.advance(HIT_TIME);
  draw();
  assert.equal(fills.filter(color => color === '#ff7890').length, 2);
  state.action('resume');
  for (let i = 0; i < 11; i++) state.advance(COMBAT_STEP);
  draw();
  for (const key of ['ally-guard', 'hero-guan-yu', 'cart-ally-chassis', 'enemy-lancer', 'cart-enemy-chassis']) {
    assert.equal(draws.filter(item => item.key === key).length, 2);
  }
  for (let i = 0; i < 2; i++) state.advance(COMBAT_STEP);
  draw();
  assert.equal(draws.filter(item => item.key === 'ally-guard').length, 1);
  assert.equal(fills.filter(color => color === '#ff7890').length, 0);
  assert.ok(state.combat.impacts.length > 0);
  for (let i = 0; i < Math.ceil(HIT_TIME / COMBAT_STEP) + 1; i++) state.advance(COMBAT_STEP);
  draw();
  assert.equal(fills.filter(color => color === '#ff7890').length, 0);
  assert.equal(draws.find(item => item.key === 'ally-guard')!.filter, 'none');
});

test('settlement advances final impact visuals without advancing combat and stops after expiry', () => {
  const state = new BattleState();
  state.action('start');
  const cart = state.combat.carts.enemy;
  state.combat.impacts.push({ x: cart.x, y: cart.y, kind: 'shell', target: 'cart', targetId: cart.id, team: 'ally', damage: 10, at: state.elapsed });
  state.combat.result = 'won';
  state.phase = 'won';
  const elapsed = state.elapsed;
  const draws: string[] = [];
  const stack: string[] = [];
  const context = {
    filter: 'none', globalAlpha: 1,
    save() { stack.push(this.filter); },
    restore() { this.filter = stack.pop() ?? 'none'; },
    drawImage() { draws.push(this.filter); },
    createLinearGradient: () => ({ addColorStop() {} }),
  };
  const ctx = new Proxy(context, { get: (target, key) => key in target ? Reflect.get(target, key) : () => {} }) as unknown as CanvasRenderingContext2D;
  const view = { width: 390, height: 844, dpr: 1 };
  const art = { 'cart-enemy-chassis': {} } as unknown as Art;
  const draw = () => { draws.length = 0; drawField(ctx, art, state, battleLayout(view), view); };
  assert.equal(state.animating, true);
  draw();
  assert.ok(draws.includes(RED_HIT_FILTER));
  state.advance(HIT_TIME + .01);
  draw();
  assert.equal(state.elapsed, elapsed);
  assert.ok(!draws.includes(RED_HIT_FILTER));
  assert.equal(state.animating, true, 'only the smoke and embers should remain');
  state.advance(SHELL_IMPACT_TIME - HIT_TIME);
  assert.equal(state.animating, false);
});

test('unsupported or throwing canvas filters degrade without interrupting rendering', () => {
  const state = new BattleState({ ...BATTLE_FORMATION, soldiers: [{ id: 'target', team: 'ally', troop: 'guard', x: 200, y: 800 }] });
  state.action('start');
  const unit = state.combat.soldiers[0];
  state.combat.impacts.push({ x: unit.x, y: unit.y, kind: 'shell', target: 'soldier', targetId: unit.id, team: 'enemy', damage: 1, at: state.elapsed });
  const view = { width: 390, height: 844, dpr: 1 };
  const art = { 'ally-guard': {} } as unknown as Art;
  for (const mode of ['missing', 'throwing'] as const) {
    let drawn = false;
    const context = { drawImage() { drawn = true; }, createLinearGradient: () => ({ addColorStop() {} }) };
    const ctx = new Proxy(context, {
      get: (target, key) => key === 'filter' ? (mode === 'throwing' ? 'none' : undefined) : key in target ? Reflect.get(target, key) : () => {},
      set: (target, key, value) => { if (key === 'filter') throw new Error('unsupported'); return Reflect.set(target, key, value); },
    }) as unknown as CanvasRenderingContext2D;
    assert.doesNotThrow(() => drawField(ctx, art, state, battleLayout(view), view));
    assert.equal(drawn, true);
  }
});
