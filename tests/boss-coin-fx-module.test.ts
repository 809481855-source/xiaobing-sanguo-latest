import assert from 'node:assert/strict';
import test from 'node:test';
import type { Art } from '../src/battle/art.ts';
import { collectBossCoinDraws } from '../src/battle/boss-coin-fx.ts';
import { COIN_TIME } from '../src/battle/combat/config.ts';
import type { FieldState } from '../src/battle/combat/presentation.ts';

test('boss coin presentation works independently and never changes its events', () => {
  const drops = Object.freeze([Object.freeze({ id: 'boss-hit', at: 1, x: 20, y: 40, coins: 3 })]);
  const state = { combat: { progression: {}, bossHitCoins: drops }, compactEffects: true, debrisTime: 1.25 } as unknown as FieldState;
  const art = { 'coin-drop': {} } as Art;
  let images = 0;
  const noop = () => {};
  const ctx = { save: noop, restore: noop, beginPath: noop, ellipse: noop, fill: noop, translate: noop,
    rotate: noop, scale: noop, drawImage: () => { images++; } } as unknown as CanvasRenderingContext2D;
  const actors = collectBossCoinDraws(ctx, art, state, state.debrisTime);
  assert.equal(actors.length, 3);
  for (const actor of actors) actor.draw();
  assert.equal(images, 3);
  assert.equal(drops[0].coins, 3);
  assert.equal(collectBossCoinDraws(ctx, {} as Art, state, state.debrisTime).length, 0);
  const expired = { ...state, debrisTime: 1 + COIN_TIME };
  assert.equal(collectBossCoinDraws(ctx, art, expired, expired.debrisTime).length, 0);
});
