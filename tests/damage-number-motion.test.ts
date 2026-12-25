import assert from 'node:assert/strict';
import test from 'node:test';
import { DAMAGE_NUMBER_TIME, DAMAGE_NUMBER_TIMING, HIT_TIME } from '../src/battle/combat/config.ts';
import { applyDamage } from '../src/battle/combat/damage.ts';
import { damageNumberStyle, drawDamagePopups } from '../src/battle/battle-ui.ts';
import type { DamagePopupAnchor } from '../src/battle/battle-ui.ts';
import { HUD_DIGITS } from '../src/battle/art.ts';
import type { Art } from '../src/battle/art.ts';
import { drawField } from '../src/battle/field.ts';
import { drawHud } from '../src/battle/hud.ts';
import { drawChallengeHud } from '../src/challenge/hud.ts';
import { battleLayout } from '../src/battle/layout.ts';
import { BattleState } from '../src/battle/state.ts';
import { ChallengeState } from '../src/challenge/state.ts';
import { damageNumberOffset, damageNumberPose } from '../src/battle/damage-number-motion.ts';
import { BATTLE_FORMATION } from './fixtures/battle.ts';

test('damage numbers snap outward, then settle, hold for half a second, and fade', () => {
  const { enter, hold, fade } = DAMAGE_NUMBER_TIMING;
  assert.equal(hold, .5);
  for (const critical of [false, true]) {
    const pose = (at: number) => damageNumberPose(at, critical)!;
    assert.equal(damageNumberPose(-.001, critical), undefined);
    assert.equal(pose(0).alpha, 1);
    assert.equal(pose(0).rise, 0);
    assert.ok(pose(0).scale < pose(.020).scale && pose(.020).scale < pose(.045).scale);
    assert.ok(pose(.058).scale > pose(enter).scale);
    assert.ok(pose(0).accent > pose(.04).accent);
    const parked = pose(enter);
    assert.equal(parked.accent, 0);
    assert.ok(parked.rise > 0 && parked.rise <= 11);
    assert.ok(parked.drift > 0 && parked.drift <= 6);
    assert.deepEqual(pose(enter + hold / 2), parked);
    assert.deepEqual(pose(enter + hold), parked);
    const fading = pose(enter + hold + fade / 2);
    assert.deepEqual({ ...fading, alpha: 1 }, parked);
    assert.ok(Math.abs(fading.alpha - .5) < 1e-9);
    assert.equal(damageNumberPose(DAMAGE_NUMBER_TIME, critical), undefined);
  }
  assert.ok(damageNumberPose(.058, true)!.scale > damageNumberPose(.058, false)!.scale * 1.06);
});

test('actual same-target hits reserve lanes until the popup expires without changing their damage', () => {
  const state = new BattleState({
    carts: BATTLE_FORMATION.carts,
    soldiers: [{ id: 'target', team: 'enemy', troop: 'guard', x: 300, y: 700, maxHp: 1000 }],
  });
  state.action('start');
  const sim = state.combat;
  const [target] = sim.soldiers;
  const hit = (time: number, repeat = 1) => {
    applyDamage(Array.from({ length: repeat }, () => ({ target, amount: 17, team: 'ally', kind: 'melee', style: 'guard' } as const)),
      sim.impacts, sim.deaths, sim.shellMisses, time, () => .5);
  };
  hit(1, 2);
  hit(1.15);
  hit(1 + DAMAGE_NUMBER_TIME + .01);
  assert.deepEqual(sim.impacts.map(hit => hit.numberLane), [0, 1, 2, 0]);
  assert.deepEqual(sim.impacts.map(hit => damageNumberOffset(hit.numberLane!)), [0, 14, -14, 0]);
  assert.equal(target.hp, 932);
  assert.ok(sim.impacts.every(hit => hit.damage === 17));
});

test('each unit draws its bar and damage together, back to front', () => {
  const state = new BattleState({
    carts: BATTLE_FORMATION.carts,
    soldiers: [
      { id: 'guard', team: 'ally', troop: 'guard', x: 355, y: 820 },
      { id: 'lancer', team: 'enemy', troop: 'lancer', x: 360, y: 790 },
      { id: 'general', team: 'enemy', troop: 'guard', hero: 'hero-zhang-fei', x: 360, y: 750 },
    ],
  });
  state.action('start');
  const { soldiers: [guard, lancer, general], impacts, deaths, shellMisses, carts } = state.combat;
  applyDamage([
    { target: guard, team: 'enemy', kind: 'melee', amount: 13 },
    { target: lancer, team: 'ally', kind: 'wave', style: 'jade', amount: 24 },
    { target: general, team: 'ally', kind: 'arrow', amount: 15 },
    { target: carts.enemy, team: 'ally', kind: 'shell', amount: 23 },
  ], impacts, deaths, shellMisses, 0, () => .5);
  const sprites = ['ally-guard', 'enemy-lancer', 'hero-zhang-fei', 'cart-enemy-chassis'];
  const labels = ['troop-hp-base', 'troop-hp-ally', 'troop-hp-enemy', 'cart-hp-enemy-base', 'cart-hp-enemy-fill'];
  const overlays = ['battle-digits', 'critical-icon-2'];
  const tagged = (keys: string[]) => Object.fromEntries(keys.map(key => [key, { key }]));
  const art = { ...tagged(sprites), hud: tagged([...labels, ...overlays]) } as unknown as Art;
  const calls: string[] = [];
  const noop = () => {};
  const gradient = () => ({ addColorStop: noop });
  const ctx = new Proxy({
    drawImage: ({ key }: { key: string }) => calls.push(key),
    createLinearGradient: gradient, createRadialGradient: gradient,
  }, { get: (target, key) => Reflect.get(target, key) ?? noop }) as unknown as CanvasRenderingContext2D;
  const view = { width: 390, height: 844, dpr: 1 };
  drawField(ctx, art, state, battleLayout(view), view);
  const firstBar = calls.findIndex(key => labels.includes(key));
  for (const key of sprites) assert.ok(calls.includes(key) && calls.lastIndexOf(key) < firstBar);
  const digits = Array(4).fill('battle-digits');
  assert.deepEqual(calls.slice(firstBar), [
    'cart-hp-enemy-base', 'cart-hp-enemy-fill', ...digits, // back: general
    'troop-hp-base', 'troop-hp-enemy', 'critical-icon-2', ...digits, // middle: lancer
    'troop-hp-base', 'troop-hp-ally', ...digits, // front: guard
    ...digits, // cart without a HUD in this field-only render
  ]);
  assert.equal(calls.filter(key => key === 'battle-digits').length, 16);
  assert.equal(calls.filter(key => key === 'critical-icon-2').length, 1);
});


test('overlapping bars follow foot depth even when a taller front troop has a higher bar on screen', () => {
  const state = new BattleState({ carts: BATTLE_FORMATION.carts, soldiers: [
    { id: 'front', team: 'ally', troop: 'guard', x: 364, y: 807, elite: true },
    { id: 'back', team: 'enemy', troop: 'guard', x: 360, y: 800 },
  ] });
  state.action('start');
  const { soldiers: [front, back], impacts, deaths, shellMisses } = state.combat;
  applyDamage([
    { target: front, team: 'enemy', kind: 'melee', amount: 18 },
    { target: back, team: 'ally', kind: 'melee', amount: 25 },
  ], impacts, deaths, shellMisses, 0, () => .5);
  const calls: string[] = [];
  const bars: { y: number; h: number }[] = [];
  const art = { hud: { 'troop-hp-base': {} } } as Art;
  const noop = () => {};
  const ctx = new Proxy({
    drawImage(_image: unknown, ...args: number[]) {
      const [, y, , h] = args.slice(-4);
      bars.push({ y, h });
      calls.push('bar');
    },
    fillText: (text: string) => calls.push(text),
    createLinearGradient: () => ({ addColorStop: noop }),
  }, { get: (target, key) => Reflect.get(target, key) ?? noop }) as unknown as CanvasRenderingContext2D;
  const view = { width: 390, height: 844, dpr: 1 };
  drawField(ctx, art, state, battleLayout(view), view);
  assert.deepEqual(calls, ['bar', '25', 'bar', '18']);
  assert.ok(bars[1].y < bars[0].y && bars[1].y + bars[1].h > bars[0].y);
});

test('both HUDs place cart health below its damage popup', () => {
  const view = { width: 390, height: 844, dpr: 1 };
  const layout = battleLayout(view);
  const keys = ['cart-hp-ally-base', 'cart-hp-ally-fill', 'battle-digits', 'pause-button'];
  const art = { hud: Object.fromEntries(keys.map(key => [key, { key }])) } as unknown as Art;
  const calls: string[] = [];
  const noop = () => {};
  const ctx = new Proxy({
    drawImage: (image: { key: string }, _x: number, y: number) => {
      const isHealthDigits = image.key === 'battle-digits' && y >= 12 * HUD_DIGITS.tileH * HUD_DIGITS.resolution;
      calls.push(isHealthDigits ? 'cart-health-digits' : image.key);
    },
    createLinearGradient: () => ({ addColorStop: noop }), createRadialGradient: () => ({ addColorStop: noop }),
  }, { get: (target, key) => Reflect.get(target, key) ?? noop }) as unknown as CanvasRenderingContext2D;
  for (const state of [new BattleState(BATTLE_FORMATION), new ChallengeState(() => .5)]) {
    state.action('start');
    const { carts, impacts, deaths, shellMisses } = state.combat;
    applyDamage([{ target: carts.ally, amount: 17, team: 'enemy', kind: 'melee' }], impacts, deaths, shellMisses, 0, () => .5);
    calls.length = 0;
    drawField(ctx, art, state, layout, view, state.elapsed, drawPopups => {
      if (state instanceof ChallengeState) drawChallengeHud(ctx, art, view, state, undefined, drawPopups);
      else drawHud(ctx, art, layout, view, state, layout.controls('running'), drawPopups);
    });
    const firstPopup = calls.indexOf('battle-digits');
    for (const key of ['cart-hp-ally-base', 'cart-hp-ally-fill', 'cart-health-digits']) {
      assert.ok(calls.includes(key) && calls.lastIndexOf(key) < firstPopup, `${key} must precede damage digits`);
    }
    assert.equal(calls.filter(key => key === 'battle-digits').length, 4);
    assert.ok(calls.indexOf('pause-button') > firstPopup);
  }
});

test('simultaneous damage segments each draw their own popup, including repeated values', () => {
  const base = { kind: 'melee', target: 'soldier', team: 'ally', x: 300, y: 700, at: 1 } as const;
  const hits = [
    { ...base, targetId: 'a', damage: 12, numberLane: 0 },
    { ...base, targetId: 'a', damage: 12, numberLane: 1 },
    { ...base, targetId: 'b', x: 460, damage: 24 },
    { ...base, targetId: 'future', at: 2, damage: 31 },
  ];
  const drawn: { text: string; x: number; y: number }[] = [];
  const noop = () => {};
  const ctx = new Proxy({ fillText: (text: string, x: number, y: number) => drawn.push({ text, x, y }) },
    { get: (target, key) => Reflect.get(target, key) ?? noop }) as unknown as CanvasRenderingContext2D;
  const original = structuredClone(hits);
  const bars = new Map([['a', { x: 300, y: 640 }], ['b', { x: 460, y: 635 }]]);
  drawDamagePopups(ctx, {}, hits, 1.1, bars);
  assert.deepEqual(drawn.map(({ text }) => text), ['12', '12', '24']);
  assert.equal(new Set(drawn.map(({ x, y }) => [x, y].join(','))).size, 3);
  assert.ok(drawn[0].y < bars.get('a')!.y && drawn[2].y < bars.get('b')!.y);
  assert.ok(Math.abs(drawn[2].x - bars.get('b')!.x) < 30);
  assert.deepEqual(hits, original);
  drawn.length = 0;
  drawDamagePopups(ctx, {}, hits, 1 + DAMAGE_NUMBER_TIME + .01, new Map());
  assert.deepEqual(drawn, []);
});

test('a combo shows one colour-coded pointer per actual health bar, not per hit', () => {
  const base = { kind: 'melee', target: 'soldier', team: 'ally', x: 300, y: 700, at: 1, damage: 12 } as const;
  const hits = [
    { ...base, targetId: 'enemy' }, { ...base, targetId: 'enemy', numberLane: 1, damage: 24, at: 1.03 },
    { ...base, targetId: 'ally', team: 'enemy' as const },
    { ...base, targetId: 'offscreen' }, { ...base, targetId: 'no-bar' },
  ];
  const anchors = new Map<string, DamagePopupAnchor>([
    ['enemy', { x: 298, y: 638, barTeam: 'enemy' }],
    ['ally', { x: 350, y: 646, barTeam: 'ally' }],
    ['offscreen', { x: -160, y: 638, barTeam: 'enemy' }],
    ['no-bar', { x: 418, y: 635 }],
  ]);
  const pointers: { x: number; y: number; color: string }[] = [];
  const digits: string[] = [];
  const noop = () => {};
  const ctx = new Proxy({
    globalAlpha: 1,
    fillStyle: '',
    fillRect(x: number, y: number, w: number, h: number) { pointers.push({ x: x + w / 2, y: y + h / 2, color: this.fillStyle }); },
    fillText(text: string) { digits.push(text); },
  }, { get: (target, key) => Reflect.get(target, key) ?? noop }) as unknown as CanvasRenderingContext2D;
  drawDamagePopups(ctx, {}, hits, 1.14, anchors, { x: 0, y: 0, w: 720, h: 1600 });
  assert.deepEqual(digits, ['12', '24', '12', '12', '12']);
  assert.deepEqual(pointers, [
    { x: 312, y: 635.5, color: '#ff7752' },
    { x: 364, y: 643.5, color: '#a4e662' },
  ]);
});

test('simultaneous popups keep the same local offset while their sizes change', () => {
  const base = { kind: 'melee', target: 'soldier', team: 'ally', x: 300, y: 700, at: 1 } as const;
  const hits = [{ ...base, targetId: 'a', damage: 12 }, { ...base, targetId: 'b', damage: 24, critical: true }];
  const bars = new Map([['a', { x: 300, y: 640 }], ['b', { x: 305, y: 643 }]]);
  const lefts: number[] = [];
  const noop = () => {};
  const ctx = new Proxy({ measureText: () => ({ width: 28 }), fillText: (_t: string, x: number) => lefts.push(x) },
    { get: (target, key) => Reflect.get(target, key) ?? noop }) as unknown as CanvasRenderingContext2D;
  const heldCenters = [.005, .048, .15, .41].map(age => {
    lefts.length = 0;
    drawDamagePopups(ctx, {}, hits, 1 + age, bars);
    return hits.map((hit, i) => {
      const pose = damageNumberPose(age, !!hit.critical)!;
      return lefts[i] + 14 * damageNumberStyle(hit.damage, hit.critical).sizeScale * pose.scale - pose.drift;
    });
  });
  assert.ok(heldCenters.every(centers => centers.every((x, i) => Math.abs(x - heldCenters[0][i]) < 1e-9)));
  assert.ok(heldCenters[0][0] !== heldCenters[0][1]);
});

test('the combat history keeps melee popups through the full hold in both modes', () => {
  for (const state of [new BattleState({ ...BATTLE_FORMATION, deploymentTime: 0 }), new ChallengeState(() => .5)]) {
    state.action('start');
    const combat = state.combat;
    const target = combat.carts.ally;
    applyDamage([{ target, amount: 17, team: 'enemy', kind: 'melee' }], combat.impacts, combat.deaths, combat.shellMisses, 0, () => .5);
    const hit = combat.impacts[0];
    const fullHoldUntil = DAMAGE_NUMBER_TIMING.enter + DAMAGE_NUMBER_TIMING.hold;
    while (combat.elapsed < fullHoldUntil - .02) combat.step();
    assert.ok(combat.elapsed > HIT_TIME && combat.elapsed < fullHoldUntil);
    assert.ok(combat.impacts.includes(hit));
    assert.equal(damageNumberPose(combat.elapsed, false)?.alpha, 1);
    while (combat.elapsed <= DAMAGE_NUMBER_TIME) combat.step();
    assert.ok(!combat.impacts.includes(hit));
  }
});
