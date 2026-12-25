import assert from 'node:assert/strict';
import test from 'node:test';
import { STANDARD_HERO_NAMES, LORD_PORTRAITS, LORDS, SPRITES } from '../src/battle/art.ts';
import type { Art, HeroSprite } from '../src/battle/art.ts';
import { drawField } from '../src/battle/field.ts';
import { HERO_SOURCE_BODY, heroSourceEyeHeight } from '../src/battle/hero-attack-atlas.ts';
import { HERO_FEET } from '../src/battle/hero-sprite.ts';
import { battleLayout } from '../src/battle/layout.ts';
import { BattleState } from '../src/battle/state.ts';
import { BATTLE_FORMATION } from './fixtures/battle.ts';

test('draw heroes around their true feet and clip their ellipses, without clipping other art', () => {
  const heroes = Object.keys(STANDARD_HERO_NAMES) as HeroSprite[];
  const state = new BattleState({ ...BATTLE_FORMATION, deploymentTime: 0, generalInterval: undefined, command: undefined,
    soldiers: [
      ...heroes.map((hero, i) => ({ id: hero, hero, troop: 'guard' as const, team: 'ally' as const, x: 300 + i, y: 650 + i })),
      { id: 'troop', troop: 'guard', team: 'ally', x: 320, y: 690 },
    ],
  });
  state.action('start');
  const { shadow } = LORDS.ally;
  const keys = [...heroes, 'ally-guard', ...Object.keys(LORD_PORTRAITS), shadow];
  const art = { ...Object.fromEntries(keys.map(key => [key, { key }])), hud: { 'hero-slot': { key: 'hero-slot' } } } as unknown as Art;
  const draws = new Map<string, Array<{ clipped: boolean; rect: number[] }>>();
  const stack: boolean[] = [];
  let clipped = false;
  const ctx = new Proxy({
    save: () => stack.push(clipped),
    restore: () => { clipped = stack.pop()!; },
    clip: () => { clipped = true; },
    createLinearGradient: () => ({ addColorStop() {} }),
    drawImage: (image: { key: string }, ...rect: number[]) => {
      const list = draws.get(image.key) ?? [];
      list.push({ clipped, rect });
      draws.set(image.key, list);
    },
  }, { get: (target, key) => key in target ? Reflect.get(target, key) : () => {} }) as unknown as CanvasRenderingContext2D;
  const view = { width: 720, height: 1600, dpr: 1 };
  drawField(ctx, art, state, battleLayout(view), view);
  for (const hero of heroes) {
    const { w, h } = SPRITES[hero];
    const [x, y] = HERO_FEET[hero];
    assert.ok(x > 0 && x < w && y >= h - 12 && y <= h);
    const scale = .7 * (heroSourceEyeHeight(hero)! / (y - HERO_SOURCE_BODY[hero]!.fallbackEyeY));
    assert.deepEqual(draws.get(hero), [{ clipped: !['hero-sima-yi', 'hero-guan-yu', 'hero-zhou-yu', 'hero-zhuge-liang'].includes(hero), rect: [-x * scale, -y * scale, w * scale, h * scale] }]);
  }
  for (const [key, count] of [['hero-slot', 10], ['ally-guard', 1], ['lord-player-north', 1], ['lord-player', 1], [shadow, 2]] as const) {
    assert.equal(draws.get(key)?.length, count);
    assert.ok(draws.get(key)?.every(draw => !draw.clipped));
  }
  assert.equal(stack.length, 0);
});
