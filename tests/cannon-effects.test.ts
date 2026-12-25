import assert from 'node:assert/strict';
import test from 'node:test';
import { battleShake } from '../src/battle/camera-shake.ts';
import { barrelRecoil, drawCannonMuzzle, drawCannonball, drawShellGround, drawShellImpact } from '../src/battle/cannon-fx.ts';
import { COMBAT_STEP, MUZZLE_FLASH_TIME, MUZZLE_SMOKE_TIME, SHELL_IMPACT_TIME } from '../src/battle/combat/config.ts';
import { BATTLE_FORMATION } from './fixtures/battle.ts';
import { planShellFlight, sampleShellArc } from '../src/battle/combat/shell-arc.ts';
import type { Impact, Projectile, ShellMiss } from '../src/battle/combat/model.ts';
import { CombatSimulation } from '../src/battle/combat/simulation.ts';
import { drawField } from '../src/battle/field.ts';
import { battleLayout } from '../src/battle/layout.ts';
import { BattleState } from '../src/battle/state.ts';
import { ChallengeState } from '../src/challenge/state.ts';

const hit: Impact = Object.freeze({ x: 270, y: 670, groundY: 700, kind: 'shell', target: 'cart', targetId: 'cart-enemy',
  at: 1, team: 'ally', damage: 23, direction: Object.freeze({ dirX: 0, dirY: -1 }) });

function canvasTrace() {
  const fills: (string | CanvasGradient | CanvasPattern)[] = [];
  const circles: { x: number; y: number; radius: number; sweep: number }[] = [];
  const radial: { inner: number[]; outer: number[]; stops: [number, string][] }[] = [];
  const opacity: number[] = [];
  let ellipses = 0, strokes = 0;
  const gradients: number[] = [];
  const pathStarts: number[][] = [];
  const translations: number[][] = [];
  let depth = 0;
  const context = {
    fillStyle: '', globalAlpha: 1,
    fill() { fills.push(this.fillStyle); opacity.push(this.globalAlpha); },
    save() { depth++; }, restore() { depth--; },
    moveTo(x: number, y: number) { pathStarts.push([x, y]); },
    translate(x: number, y: number) { translations.push([x, y]); },
    arc(x: number, y: number, radius: number, start: number, end: number) {
      circles.push({ x, y, radius, sweep: end - start });
    },
    ellipse() { ellipses++; },
    stroke() { strokes++; },
    createRadialGradient(x: number, y: number, r: number, x2: number, y2: number, r2: number) {
      const stops: [number, string][] = [];
      radial.push({ inner: [x, y, r], outer: [x2, y2, r2], stops });
      return { addColorStop(offset: number, color: string) { stops.push([offset, color]); } };
    },
    createLinearGradient(x: number) { gradients.push(x); return { addColorStop() {} }; },
  };
  const ctx = new Proxy(context, { get: (target, key) => key in target ? Reflect.get(target, key) : () => {} }) as unknown as CanvasRenderingContext2D;
  return { ctx, fills, circles, radial, opacity, gradients, translations, pathStarts,
    ellipseCount: () => ellipses, strokeCount: () => strokes, depth: () => depth };
}

test('a confirmed shell impact draws a fast hot core, an expanding halo and longer-lived smoke', () => {
  const { ctx, fills, circles, depth } = canvasTrace();
  drawShellGround(ctx, hit, .99);
  drawShellImpact(ctx, hit, .99);
  assert.deepEqual(fills, []);
  drawShellGround(ctx, hit, 1);
  const [first] = circles;
  assert.deepEqual([first.x, first.y], [270, 700]);
  drawShellGround(ctx, hit, 1.19);
  assert.ok(circles[1].radius > first.radius * 2);
  drawShellImpact(ctx, hit, 1.025);
  assert.ok(fills.includes('#fff6bd') && fills.includes('#ff7625'));
  fills.length = 0;
  drawShellImpact(ctx, hit, 1.55);
  assert.ok(fills.includes('#62402e'), 'smoke remains after the hot fireball cools');
  assert.ok(!fills.includes('#fff6bd'));
  fills.length = 0;
  circles.length = 0;
  drawShellGround(ctx, hit, 1 + SHELL_IMPACT_TIME + .01);
  drawShellImpact(ctx, hit, 1 + SHELL_IMPACT_TIME + .01);
  assert.deepEqual(fills, []);
  assert.deepEqual(circles, []);
  assert.equal(depth(), 0);
});

test('an ally miss uses one soft circular gradient at contact, with no strokes or flattened rings', () => {
  const miss: ShellMiss = { kind: 'shell', team: 'ally', x: 211, y: 530, groundY: 560,
    direction: { dirX: 1, dirY: 0 }, at: 1 };
  const { ctx, circles, radial, opacity, ellipseCount, strokeCount, depth } = canvasTrace();
  drawShellGround(ctx, miss, .98);
  assert.equal(circles.length, 0);
  drawShellGround(ctx, miss, 1.10);
  assert.equal(circles.length, 1);
  const [circle] = circles;
  assert.deepEqual([circle.x, circle.y, circle.sweep], [211, 560, Math.PI * 2]);
  const [glow] = radial;
  assert.deepEqual(glow.inner, [211, 560, 0]);
  assert.deepEqual(glow.outer, [211, 560, circle.radius]);
  assert.equal(glow.stops[0][0], 0);
  assert.equal(glow.stops.at(-1)?.[0], 1);
  assert.ok(glow.stops[0][1].endsWith(',0)') && glow.stops.at(-1)?.[1].endsWith(',0)'));
  assert.ok(glow.stops.length >= 5);
  drawShellGround(ctx, miss, 1.25);
  assert.ok(circles[1].radius > circle.radius && opacity[1] < opacity[0]);
  drawShellGround(ctx, miss, 1.49);
  assert.equal(circles.length, 2);
  assert.equal(ellipseCount(), 0);
  assert.equal(strokeCount(), 0);
  assert.equal(depth(), 0);
});

test('the fired barrel alone recoils; the projectile wake never reaches behind the launch point', () => {
  const cart = new CombatSimulation(BATTLE_FORMATION).carts.ally;
  const cannon = cart.cannon!;
  cannon.flash = { ...cannon.stats.muzzles[1], at: 1, dirX: 0, dirY: -1 };
  assert.ok(barrelRecoil(cart, 1, 1) > 6);
  assert.equal(barrelRecoil(cart, 0, 1), 0);
  assert.equal(barrelRecoil(cart, 1, 1.25), 0);
  const { ctx, fills, gradients, depth } = canvasTrace();
  drawCannonMuzzle(ctx, cart, 1.015, false);
  assert.ok(fills.includes('#fff6bd'));
  fills.length = 0;
  drawCannonMuzzle(ctx, cart, 1 + MUZZLE_FLASH_TIME + .02, false);
  assert.ok(fills.includes('#62402e'));
  assert.ok(!fills.includes('#fff6bd'));
  fills.length = 0;
  drawCannonMuzzle(ctx, cart, 1 + MUZZLE_SMOKE_TIME + .01, false);
  assert.deepEqual(fills, []);
  const shot: Projectile = { ...cannon.stats.muzzles[1], traveled: 6, dirX: 0, dirY: -1, team: 'ally',
    kind: 'shell', damage: 23, speed: 930, targetId: 'target' };
  drawCannonball(ctx, shot, 1);
  assert.deepEqual(gradients, [-6]);
  assert.equal(depth(), 0);
});

test('the enemy left shell stays green and only the right muzzle uses blues and recoils after its own shot', () => {
  const cart = new CombatSimulation(BATTLE_FORMATION).carts.enemy;
  const cannon = cart.cannon!;
  const muzzle = cannon.stats.muzzles[1];
  cannon.flash = { ...muzzle, at: 1, dirX: 0, dirY: 1 };
  assert.ok(barrelRecoil(cart, 1, 1) > 6);
  assert.equal(barrelRecoil(cart, 0, 1), 0);
  const { ctx, fills, radial, translations } = canvasTrace();
  drawCannonMuzzle(ctx, cart, 1.015, false);
  assert.deepEqual(translations[0], [muzzle.x, muzzle.y]);
  assert.ok(fills.includes('#287dff') && fills.includes('#5bd6ff') && fills.includes('#e0f8ff'));
  fills.length = 0;
  radial.length = 0;
  const shot: Projectile = { ...muzzle, traveled: 44, dirX: 0, dirY: 1, team: 'enemy',
    kind: 'shell', damage: cannon.stats.damage, speed: cannon.stats.speed, targetId: 'target' };
  drawCannonball(ctx, shot, 1);
  assert.ok(fills.includes('#5bd6ff') && fills.includes('#172f53') && fills.includes('#e0f8ff'));
  assert.equal(radial[0].stops.at(-1)?.[1], 'rgba(40,125,255,0)');
  assert.ok(!fills.includes('#ff7625') && !fills.includes('#ffbe3f'));
  const left = cannon.stats.muzzles[0];
  fills.length = 0;
  drawCannonball(ctx, { ...shot, ...left }, 1);
  assert.ok(fills.includes('#d4ed67') && fills.includes('#ffffc6'));
  assert.ok(!fills.includes('#5bd6ff'));
});

test('green and blue enemy contacts use the same soft circle with their own shell colors', () => {
  const { ctx, circles, radial, opacity, ellipseCount, strokeCount } = canvasTrace();
  for (const [shellTint, highlight] of [['green', 'rgba(198,253,89,.96)'], ['blue', 'rgba(115,219,255,.96)']] as const) {
    drawShellGround(ctx, { ...hit, team: 'enemy', shellTint }, 1.16);
    assert.ok(radial.at(-1)?.stops.some(([, color]) => color === highlight));
  }
  assert.equal(circles.length, 2);
  assert.deepEqual(circles[1], circles[0]);
  assert.deepEqual([circles[0].x, circles[0].y, circles[0].sweep], [hit.x, hit.groundY, Math.PI * 2]);
  assert.equal(opacity[0], opacity[1]);
  assert.equal(ellipseCount(), 0);
  assert.equal(strokeCount(), 0);
});

test('shell bursts kick once, settle without oscillating, and leave time between shakes', () => {
  const sim = new CombatSimulation(BATTLE_FORMATION);
  const still = { x: 0, y: 0 };
  sim.impacts.push(hit);
  assert.deepEqual(battleShake(sim, .95), still);
  const cartHit = battleShake(sim, 1);
  const unitHit = battleShake({ ...sim, impacts: [{ ...hit, target: 'soldier' }] }, 1);
  assert.ok(cartHit.y > unitHit.y && unitHit.y > 0 && cartHit.y <= 4);

  const earlyTail = battleShake(sim, 1.025);
  const lateTail = battleShake(sim, 1.075);
  assert.ok(cartHit.y > earlyTail.y && earlyTail.y > lateTail.y && lateTail.y > 0);
  assert.deepEqual(battleShake(sim, 1.1), still);

  const cannon = sim.carts.ally.cannon!;
  cannon.flash = { ...cannon.stats.muzzles[0], at: 1, dirX: 0, dirY: 1 };
  sim.impacts.push(hit, { ...hit, at: 1.06 });
  assert.deepEqual(battleShake(sim, 1), cartHit, 'same-tick blasts and muzzle flashes do not stack');
  assert.deepEqual(battleShake(sim, 1.075), lateTail, 'a nearby blast does not restart the first kick');
  assert.deepEqual(battleShake(sim, 1.13), still, 'a nearby blast cannot start a second kick');
  sim.impacts.push({ ...hit, at: 1.27 });
  assert.deepEqual(battleShake(sim, 1.27), cartHit, 'another burst can shake after a quiet gap');
});

test('ground explosions shake the shared field in versus and challenge, unlike hero impacts', () => {
  const view = { width: 390, height: 844, dpr: 1 };
  const layout = battleLayout(view);
  for (const state of [new BattleState(BATTLE_FORMATION), new ChallengeState(() => .3)]) {
    state.action('start');
    const at = state.debrisTime;
    const { ctx, translations } = canvasTrace();
    state.combat.impacts.push({ ...hit, at, kind: 'wave', style: 'halberd', critical: true });
    assert.deepEqual(drawField(ctx, {}, state, layout, view), { x: 0, y: 0 });
    assert.deepEqual(translations[0], [layout.field.x, layout.field.y]);

    translations.length = 0;
    state.combat.shellMisses.push({ kind: 'shell', team: 'enemy', x: 270, y: 670,
      groundY: 700, at, direction: { dirX: 0, dirY: 1 } });
    const shake = drawField(ctx, {}, state, layout, view);
    assert.ok(shake.y < 0);
    assert.deepEqual(translations[0], [layout.field.x + shake.x, layout.field.y + shake.y]);
  }
});


test('a lobbed shell starts its hot wake at the muzzle and then follows the same arc', () => {
  const { carts } = new CombatSimulation(BATTLE_FORMATION);
  const cannon = carts.ally.cannon!;
  const muzzle = cannon.stats.muzzles[0];
  const flight = planShellFlight(muzzle, carts.enemy, cannon.stats.speed, carts.ally.x);
  const { arc } = flight;
  const shot: Projectile = { ...sampleShellArc(arc, 0), flight, kind: 'shell', team: 'ally',
    targetId: carts.enemy.id, speed: cannon.stats.speed, damage: cannon.stats.damage };
  const { ctx, pathStarts, depth } = canvasTrace();
  drawCannonball(ctx, shot, 1);
  assert.deepEqual(pathStarts, []);
  flight.tick = 1;
  Object.assign(shot, sampleShellArc(arc, 1 / arc.ticks));
  drawCannonball(ctx, shot, 1);
  assert.deepEqual(pathStarts[0], [muzzle.x, muzzle.y]);
  pathStarts.length = 0;
  flight.tick = Math.floor(arc.ticks / 2);
  const end = flight.tick / arc.ticks;
  Object.assign(shot, sampleShellArc(arc, end));
  drawCannonball(ctx, shot, 1);
  const wakeStart = sampleShellArc(arc, end - 119 / (shot.speed * arc.ticks * COMBAT_STEP));
  assert.deepEqual(pathStarts[0], [wakeStart.x, wakeStart.y]);
  assert.equal(depth(), 0);
});
