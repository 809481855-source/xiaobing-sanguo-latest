import assert from 'node:assert/strict';
import test from 'node:test';
import { LORD_PORTRAITS, LORDS } from '../src/battle/catalog.ts';
import { CART_BOUNCE } from '../src/battle/combat/config.ts';
import { GENERAL_SLOTS } from '../src/battle/combat/formation.ts';
import { drawField } from '../src/battle/field.ts';
import { battleLayout } from '../src/battle/layout.ts';
import { lordRestSprite } from '../src/battle/lord-pose.ts';
import { BattleState } from '../src/battle/state.ts';
import { CART_LAYERS, SPRITES } from '../src/battle/art.ts';
import type { Art } from '../src/battle/art.ts';
import { BattleGame } from '../src/battle/game.ts';
import { BATTLE_FORMATION } from './fixtures/battle.ts';

test('soldier sprites mirror towards their target without mirroring entry or heroes', () => {
  for (const team of ['ally', 'enemy'] as const) {
    const state = new BattleState({ ...BATTLE_FORMATION, deploymentTime: 0, generalInterval: undefined, command: undefined,
      soldiers: [{ id: 'soldier', team, troop: 'guard', x: 360, y: 800 }] });
    state.action('start');
    const unit = state.combat.soldiers[0];
    const key = `${team}-guard`;
    const art = { [key]: { key } } as unknown as Art;
    let mirrored = false;
    let drawn = false;
    const stack: boolean[] = [];
    const ctx = new Proxy({
      save: () => stack.push(mirrored),
      restore: () => { mirrored = stack.pop()!; },
      scale: (x: number) => { if (x < 0) mirrored = !mirrored; },
      drawImage: (image: { key: string }) => { if (image.key === key) drawn = mirrored; },
      createLinearGradient: () => ({ addColorStop() {} }),
    }, { get: (target, name) => name in target ? Reflect.get(target, name) : () => {} }) as unknown as CanvasRenderingContext2D;
    const view = { width: 390, height: 844, dpr: 1 };
    const draw = () => { drawn = false; drawField(ctx, art, state, battleLayout(view), view); return drawn; };
    unit.targetId = 'target';
    unit.mode = 'windup';
    unit.aimX = -1;
    assert.equal(draw(), true);
    unit.aimX = 1;
    assert.equal(draw(), false);
    unit.aimX = -1;
    unit.entry = { startY: unit.y, mergeY: unit.y, destination: { x: unit.x, y: unit.y }, merged: false };
    assert.equal(draw(), false);
    unit.entry = undefined;
    unit.targetId = undefined;
    assert.equal(draw(), false);
  }
});

const poseKey = (sprite: string, x: number) => sprite in LORD_PORTRAITS ? `${sprite}:${x}` : sprite;

test('generals sway around the slot center at rest without changing attacks or lords', () => {
  const state = new BattleState(BATTLE_FORMATION);
  state.action('start');
  for (let i = 0; i < 3; i++) state.advance(.25);
  const heroes = state.combat.soldiers.filter(unit => unit.hero);
  assert.equal(heroes.length, 2);
  const art = Object.fromEntries([...heroes.map(unit => unit.hero!), ...Object.keys(LORD_PORTRAITS)].map(key => [key, { key }])) as unknown as Art;
  type Pose = { angle: number; scale: number[]; anchor: number[] };
  const poses = new Map<string, Pose>();
  const transforms: Pose[] = [];
  let angle = 0, scale = [1, 1], anchor: number[] = [];
  const ctx = new Proxy({
    save() { transforms.push({ angle, scale, anchor }); },
    restore() { ({ angle, scale, anchor } = transforms.pop()!); },
    translate: (x: number, y: number) => { anchor = [x, y]; },
    rotate: (value: number) => { angle = value; },
    scale: (x: number, y: number) => { scale = [scale[0] * x, scale[1] * y]; },
    drawImage: (image: { key: string }) => { if (image.key) poses.set(poseKey(image.key, anchor[0]), { angle, scale, anchor }); },
    createLinearGradient: () => ({ addColorStop() {} }),
  }, { get: (target, key) => key in target ? Reflect.get(target, key) : () => {} }) as unknown as CanvasRenderingContext2D;
  const view = { width: 390, height: 844, dpr: 1 };
  const layout = battleLayout(view);
  const fieldScale = [layout.scale, layout.scale];
  const draw = () => { poses.clear(); drawField(ctx, art, state, layout, view); return new Map(poses); };
  let time = state.elapsed;
  Object.defineProperty(state, 'elapsed', { get: () => time });
  for (const unit of heroes) {
    unit.mode = 'idle';
    unit.strikeUntil = 0;
    const { x, y } = GENERAL_SLOTS.find(slot => slot.id === unit.id)!;
    assert.deepEqual({ x: unit.x, y: unit.y }, { x, y });
    time = unit.enteredAt!;
    assert.deepEqual(draw().get(unit.hero!)!.anchor, [x, y], 'summon glow must not lift the feet');

    time = 3;
    const first = draw();
    const pose = first.get(unit.hero!)!;
    const lord = first.get(poseKey(lordRestSprite(unit.team, 'running'), LORDS[unit.team].x))!;
    assert.ok(Math.abs(pose.angle) > .005 && Math.abs(pose.angle) < .04);
    assert.deepEqual(pose.scale, fieldScale);
    assert.deepEqual(pose.anchor, [x, y]);
    const idle = Math.sin(time * 3 + (unit.team === 'ally' ? 0 : 1));
    const direction = unit.team === 'ally' ? -1 : 1;
    assert.ok(Math.abs(lord.angle - direction * idle * .018) < 1e-10);
    assert.ok(Math.abs(lord.scale[0] / layout.scale - (1 + idle * .008)) < 1e-10);
    assert.ok(Math.abs(lord.scale[1] / layout.scale - (1 - idle * .012)) < 1e-10);
    time += Math.PI / 2.4;
    const opposite = draw().get(unit.hero!)!;
    assert.ok(Math.abs(opposite.angle + pose.angle) < 1e-10);
    assert.deepEqual(opposite.scale, fieldScale);
    assert.deepEqual(opposite.anchor, [x, y]);
    time = 3;
    unit.mode = 'windup';
    const windup = draw().get(unit.hero!)!;
    assert.ok(Math.abs(windup.angle - direction * (idle * .018 - .045)) < 1e-10);
    assert.deepEqual(windup.scale, fieldScale);
    assert.ok(Math.abs(windup.anchor[1] - (unit.y - 3 * unit.aimY)) < 1e-10);
    unit.mode = 'idle';
    unit.strikeUntil = state.elapsed + .01;
    const strike = draw().get(unit.hero!)!;
    assert.deepEqual(strike.scale, fieldScale);
    assert.ok(strike.anchor[1] !== pose.anchor[1]);
    unit.strikeUntil = 0;
  }
});

test('both lords and fixed generals animate from combat signals without moving their positions', () => {
  const state = new BattleState(BATTLE_FORMATION);
  state.action('start');
  for (let i = 0; i < 3; i++) state.advance(.25);
  const heroes = state.combat.soldiers.filter(unit => unit.hero);
  assert.equal(heroes.length, 2);
  const art = Object.fromEntries([...heroes.map(unit => unit.hero!), ...Object.keys(LORD_PORTRAITS)].map(key => [key, { key }])) as unknown as Art;
  const rotations = new Map<string, number>();
  let angle = 0, anchorX = 0;
  const ctx = new Proxy({
    translate: (x: number) => { anchorX = x; },
    rotate: (value: number) => { angle = value; },
    drawImage: (image: { key: string }) => { if (image.key) rotations.set(poseKey(image.key, anchorX), angle); },
    createLinearGradient: () => ({ addColorStop() {} }),
  }, { get: (target, key) => key in target ? Reflect.get(target, key) : () => {} }) as unknown as CanvasRenderingContext2D;
  const view = { width: 390, height: 844, dpr: 1 };
  const draw = () => { rotations.clear(); drawField(ctx, art, state, battleLayout(view), view); return new Map(rotations); };
  const positions = heroes.map(({ x, y }) => ({ x, y }));
  for (const unit of heroes) Object.assign(unit, { mode: 'idle', swingAt: undefined, strikeUntil: 0 });
  const idle = draw();
  for (const unit of heroes) { unit.mode = 'windup'; unit.swingAt = state.elapsed + .2; }
  for (const team of ['ally', 'enemy'] as const) state.combat.carts[team].cannon!.aim = { targetId: 'target', fireAt: state.elapsed + .2 };
  const windup = draw();
  for (const unit of heroes) assert.notEqual(windup.get(unit.hero!), idle.get(unit.hero!));
  for (const team of ['ally', 'enemy'] as const) {
    const key = poseKey(lordRestSprite(team, 'running'), LORDS[team].x);
    assert.notEqual(windup.get(key), idle.get(key));
  }
  for (const unit of heroes) { unit.mode = 'idle'; unit.strikeUntil = state.elapsed + .1; }
  for (const team of ['ally', 'enemy'] as const) {
    const cannon = state.combat.carts[team].cannon!;
    cannon.aim = undefined;
    cannon.flash = { ...cannon.stats.muzzles[0], at: state.elapsed };
  }
  const strike = draw();
  for (const unit of heroes) assert.notEqual(strike.get(unit.hero!), idle.get(unit.hero!));
  for (const team of ['ally', 'enemy'] as const) {
    const key = poseKey(lordRestSprite(team, 'running'), LORDS[team].x);
    assert.notEqual(strike.get(key), idle.get(key));
  }
  assert.deepEqual(heroes.map(({ x, y }) => ({ x, y })), positions);
  for (const unit of heroes) assert.deepEqual({ x: unit.x, y: unit.y }, (({ x, y }) => ({ x, y }))(GENERAL_SLOTS.find(slot => slot.id === unit.id)!));
  state.action('pause');
  state.advance(.25);
  assert.deepEqual(draw(), strike);
});

test('cart parts vibrate only after starting, freeze on pause and preserve layer order and combat state', () => {
  const state = new BattleState(BATTLE_FORMATION);
  const keys = (['ally', 'enemy'] as const).flatMap(team => CART_LAYERS[team].map(layer => layer.sprite));
  const art = Object.fromEntries(keys.map(key => [key, { key }])) as unknown as Art;
  const images: { key: string; x: number; y: number }[] = [];
  const ctx = new Proxy({
    drawImage: (image: { key: string }, x: number, y: number) => { images.push({ key: image.key, x, y }); },
    createLinearGradient: () => ({ addColorStop() {} }),
  }, { get: (target, key) => key in target ? Reflect.get(target, key) : () => {} }) as unknown as CanvasRenderingContext2D;
  const view = { width: 390, height: 844, dpr: 1 };
  const draw = () => { images.length = 0; drawField(ctx, art, state, battleLayout(view), view); return structuredClone(images); };
  const ready = draw();
  for (const image of ready) assert.deepEqual({ x: image.x, y: image.y }, (({ x, y }) => ({ x, y }))(SPRITES[image.key as keyof typeof SPRITES]));
  state.action('start');
  state.advance(.25);
  const before = structuredClone(state.combat.carts);
  const first = draw();
  state.advance(.25);
  const second = draw();
  const wheels = new Set(['cart-ally-left-wheel', 'cart-ally-right-wheel']);
  for (const team of ['ally', 'enemy'] as const) {
    const body = `cart-${team}-${team === 'ally' ? 'chassis' : 'floor'}` as keyof typeof SPRITES;
    for (const [index, layer] of CART_LAYERS[team].entries()) {
      const a = first.find(image => image.key === layer.sprite)!;
      const b = second.find(image => image.key === layer.sprite)!;
      const original = SPRITES[layer.sprite];
      assert.equal(a.x, original.x);
      if (layer.sprite.endsWith('-shadow') || wheels.has(layer.sprite)) {
        assert.equal(a.y, original.y);
        assert.deepEqual(a, b);
      } else {
        for (const [image, time] of [[a, .25], [b, .5]] as const) {
          const offset = Math.sin(time * CART_BOUNCE.bodyAngularSpeed) * CART_BOUNCE.bodyAmplitude;
          const expected = layer.sprite === body ? offset
            : layer.sprite === 'cart-ally-decorative-wheel' ? offset * CART_BOUNCE.decorativeWheelRatio
            : offset + (Math.sin(time * CART_BOUNCE.partAngularSpeed + index) - Math.sin(index)) * CART_BOUNCE.partAmplitude;
          assert.ok(Math.abs(image.y - original.y - expected) < 1e-10, layer.sprite);
        }
      }
    }
  }
  assert.deepEqual(first.map(image => image.key), ready.map(image => image.key));
  assert.deepEqual(state.combat.carts, before);
  state.action('pause');
  state.advance(.25);
  assert.deepEqual(draw(), second);
  state.action('reset');
  assert.deepEqual(draw(), ready);
});

test('game frame loop animates ready carts and freezes them on pause', async () => {
  const frames: ((time: number) => void)[] = [];
  const positions = new Map<string, number>();
  const ctx = new Proxy({
    drawImage: (image: { key: string }, _x: number, y: number) => positions.set(image.key, y),
    createLinearGradient: () => ({ addColorStop() {} }),
  }, { get: (target, key) => key in target ? Reflect.get(target, key) : () => {} }) as unknown as CanvasRenderingContext2D;
  const game = new BattleGame({
    surface: { width: 0, height: 0 }, context: ctx,
    manualBattleStart: true, requestFrame: callback => frames.push(callback),
    loadImage: async path => ({ key: path.split('/').at(-1)!.replace('.png', '') }) as unknown as CanvasImageSource,
  });
  game.resize({ width: 390, height: 844, dpr: 1 });
  await game.load();
  await game.preloadBattle();
  const frame = (time: number) => { const callback = frames.shift(); assert.ok(callback); callback(time); };
  frame(0);
  game.act('enter');
  game.act('mode-versus');
  frame(100);
  const initial = new Map(positions);
  const dt = Math.PI / 24;
  frame(100 + dt * 1000);
  const offset = Math.sin(dt * CART_BOUNCE.bodyAngularSpeed) * CART_BOUNCE.bodyAmplitude;
  for (const team of ['ally', 'enemy'] as const) {
    const body = `cart-${team}-${team === 'ally' ? 'chassis' : 'floor'}`;
    assert.ok(Math.abs(positions.get(body)! - initial.get(body)! - offset) < 1e-8);
    assert.equal(positions.get(`cart-${team}-shadow`), initial.get(`cart-${team}-shadow`));
  }
  const decorativeWheel = 'cart-ally-decorative-wheel';
  assert.ok(Math.abs(positions.get(decorativeWheel)! - initial.get(decorativeWheel)! - offset * CART_BOUNCE.decorativeWheelRatio) < 1e-8);
  for (const wheel of ['cart-ally-left-wheel', 'cart-ally-right-wheel']) {
    assert.equal(positions.get(wheel), initial.get(wheel));
  }
  game.act('start');
  frame(300);
  game.act('pause');
  frame(400);
  assert.equal(frames.length, 0);
});
