import assert from 'node:assert/strict';
import test from 'node:test';
import { BATTLE_FORMATION } from './fixtures/battle.ts';
import { COIN_TIME, COMBAT_STEP } from '../src/battle/combat/config.ts';
import { drawField } from '../src/battle/field.ts';
import { collectCoinDraws } from '../src/battle/coin-fx.ts';
import { battleLayout } from '../src/battle/layout.ts';
import { BattleState } from '../src/battle/state.ts';
import { ChallengeState } from '../src/challenge/state.ts';
import type { FieldState } from '../src/battle/combat/presentation.ts';
import type { Art } from '../src/battle/art.ts';

function coinRecorder(state: FieldState) {
  const draws: { key: string; alpha: number; width: number; height: number; sourceX: number; sourceY: number; x: number; y: number; scaleX: number; angle: number }[] = [];
  const stack: number[] = [];
  let scaleX = 1;
  let angle = 0;
  const context = {
    globalAlpha: 1,
    x: 0,
    y: 0,
    save() { stack.push(this.globalAlpha); },
    restore() { this.globalAlpha = stack.pop() ?? 1; },
    translate(x: number, y: number) { this.x = x; this.y = y; },
    rotate(value: number) { angle = value; },
    scale(x: number) { scaleX = x; },
    drawImage(image: { key: string }, ...args: number[]) {
      draws.push({ key: image.key, alpha: this.globalAlpha, width: args.at(-2)!, height: args.at(-1)!, sourceX: args[0], sourceY: args[1], x: this.x, y: this.y, scaleX, angle });
    },
    createLinearGradient: () => ({ addColorStop() {} }),
  };
  const ctx = new Proxy(context, { get: (target, key) => key in target ? Reflect.get(target, key) : () => {} }) as unknown as CanvasRenderingContext2D;
  const art = { 'coin-drop': { key: 'coin' }, 'ally-guard': { key: 'troop' } } as unknown as Art;
  const view = { width: 390, height: 844, dpr: 1 };
  const draw = () => { draws.length = 0; drawField(ctx, art, state, battleLayout(view), view); return draws.filter(item => item.key === 'coin'); };
  return { draw, draws };
}

test('versus troop coins stay opaque and still for one second before fading after settlement', () => {
  const state = new BattleState({
    soldiers: [
      { id: 'troop', team: 'ally', troop: 'guard', x: 200, y: 800, maxHp: 1 },
      { id: 'hero', team: 'enemy', troop: 'guard', hero: 'hero-guan-yu', x: 500, y: 800, maxHp: 1 },
    ],
    carts: { ally: { ...BATTLE_FORMATION.carts.ally, cannon: undefined }, enemy: { ...BATTLE_FORMATION.carts.enemy, cannon: undefined } },
  });
  state.action('start');
  for (const unit of state.combat.soldiers) state.combat.projectiles.push({
    kind: 'shell', team: unit.team === 'ally' ? 'enemy' : 'ally', targetId: unit.id,
    x: unit.x, y: unit.y - 37, dirX: 0, dirY: 1, damage: 1, speed: 600,
  });
  state.advance(COMBAT_STEP);
  assert.equal(state.combat.deaths.length, 1);
  assert.equal(state.combat.deaths[0].id, 'troop');
  assert.equal(state.combat.soldiers[0].hp, 0);
  assert.equal(state.combat.soldiers[1].mode, 'fallen');
  assert.ok(state.combat.result);

  const { draw, draws } = coinRecorder(state);
  const death = state.combat.deaths[0];
  const counts = new Set<number>();
  for (let i = 0; i < 100; i++) {
    state.combat.deaths[0] = { ...death, id: `troop-${i}` };
    const first = draw();
    const second = draw();
    assert.ok(first.length >= 1 && first.length <= 5);
    assert.deepEqual(second, first);
    counts.add(first.length);
  }
  assert.deepEqual([...counts].sort(), [1, 2, 3, 4, 5]);
  state.advance(1.5);
  const lands = new Set<string>();
  for (let i = 0; i < 100; i++) {
    state.combat.deaths[0] = { ...death, id: `troop-${i}` };
    const coins = draw();
    lands.add(coins.map(item => `${Math.round(item.x)},${Math.round(item.y)}`).join(','));
    for (let a = 0; a < coins.length; a++) for (let b = a + 1; b < coins.length; b++) {
      assert.ok(Math.hypot(coins[a].x - coins[b].x, coins[a].y - coins[b].y) >= 20);
    }
  }
  assert.ok(lands.size > 90);
  const resting = new Set<number>();
  for (let i = 0; i < 100; i++) {
    state.combat.deaths[0] = { ...death, id: `rest-${i}`, at: state.debrisTime - 2 };
    for (const coin of draw()) resting.add(Math.round(coin.angle * 20));
  }
  assert.ok(resting.size > 60);
  state.combat.deaths[0] = { ...death, id: 'settle', at: state.debrisTime - 2 };
  assert.ok(draw().every(item => Math.abs(item.scaleX) > .95));
  state.combat.deaths[0] = death;
  draw();
  assert.ok(draws.every(item => item.key !== 'troop'));
  assert.ok(draws.filter(item => item.key === 'coin').every(item => Math.max(item.width, item.height) <= 36));
  const elapsed = state.elapsed;
  state.advance(.25);
  const grounded = draw();
  assert.ok(grounded.length > 0 && grounded.every(item => item.alpha === 1));
  state.advance(1);
  assert.deepEqual(draw(), grounded);
  state.advance(.15);
  const fading = draw();
  assert.equal(fading.length, grounded.length);
  assert.ok(fading.every(item => item.alpha > 0 && item.alpha < 1));
  assert.equal(state.elapsed, elapsed);
  state.advance(COIN_TIME);
  assert.equal(draw().length, 0);
  assert.equal(state.animating, false);
});

test('challenge keeps the coin on the ground through pause and the settlement screen', () => {
  const state = new ChallengeState(() => .5, true);
  const { draw } = coinRecorder(state);
  state.action('start');
  for (let i = 0; i < 4; i++) state.advance(.25);
  state.combat.deaths.push({ id: 'enemy-troop', team: 'enemy', x: 320, y: 800, coins: 1, at: state.elapsed });
  for (let i = 0; i < 7; i++) state.advance(.25);
  const grounded = draw();
  assert.equal(grounded.length, 1);
  assert.equal(grounded[0].alpha, 1);

  state.action('pause');
  state.advance(.25);
  assert.deepEqual(draw(), grounded);
  state.action('resume');
  state.combat.carts.ally.hp = 0;
  state.advance(COMBAT_STEP);
  assert.equal(state.phase, 'lost');
  const elapsed = state.elapsed;
  for (let i = 0; i < 3; i++) state.advance(.25);
  assert.equal(state.animating, true, 'coin outlasts the usual challenge aftermath');
  for (let i = 0; i < 13; i++) state.advance(COMBAT_STEP);
  assert.deepEqual(draw(), grounded);
  state.advance(.15);
  const fading = draw();
  assert.equal(fading.length, 1);
  assert.ok(fading[0].alpha > 0 && fading[0].alpha < 1);
  state.advance(.25);
  assert.equal(draw().length, 0);
  assert.equal(state.animating, false);
  assert.equal(state.elapsed, elapsed);
});


test('nearby simultaneous rewarded deaths reduce coin sprites, not reward data, in both modes', () => {
  for (const state of [new BattleState(undefined, () => () => .5, true), new ChallengeState(() => .5, true)]) {
    state.action('start');
    for (let i = 0; i < 4; i++) state.advance(.25);
    const at = state.debrisTime;
    const deaths = [
      { id: 'a', team: 'enemy', x: 320, y: 800, coins: 4, at },
      { id: 'b', team: 'enemy', x: 330, y: 805, coins: 4, at },
      { id: 'c', team: 'enemy', x: 600, y: 800, coins: 4, at },
    ] as const;
    state.combat.deaths.length = 0;
    state.combat.deaths.push(...deaths);
    const ctx = {} as CanvasRenderingContext2D;
    const sprites = collectCoinDraws(ctx, {} as Art, state, at);
    assert.equal(sprites.length, 9, '4 isolated + 1 crowded + 4 distant');
    assert.deepEqual(state.combat.deaths.map(death => death.coins), [4, 4, 4]);
    state.combat.deaths.splice(0, 1);
    assert.equal(collectCoinDraws(ctx, {} as Art, state, at + .1).length, 5, 'no visual count flicker when an earlier event is removed');
  }
});
