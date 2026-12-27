import assert from 'node:assert/strict';
import test from 'node:test';
import type { Art } from '../src/battle/art.ts';
import { BATTLE_FORMATION } from './fixtures/battle.ts';
import { CART_BOUNDS, LORD_PORTRAITS, LORDS, SPRITES } from '../src/battle/catalog.ts';
import { CART_BOUNCE } from '../src/battle/combat/config.ts';
import { drawField } from '../src/battle/field.ts';
import { battleLayout } from '../src/battle/layout.ts';
import { BattleState } from '../src/battle/state.ts';

test('shadows and ordinary troops retain ground depth while heroes render above troops', () => {
  const state = new BattleState({ ...BATTLE_FORMATION, deploymentTime: 0, generalInterval: undefined, command: undefined, soldiers: [
    { id: 'back', team: 'enemy', troop: 'guard', x: 300, y: 300 },
    { id: 'front', team: 'ally', troop: 'lancer', x: 300, y: 430 },
    { id: 'general', team: 'ally', troop: 'guard', hero: 'hero-guan-yu', x: 300, y: 420 },
    { id: 'entry', team: 'ally', troop: 'archer', x: 300, y: 410 },
  ] });
  state.action('start');
  const entry = state.combat.soldiers.find(unit => unit.id === 'entry')!;
  entry.recruitedAt = 0;
  entry.entry = { startY: 410, mergeY: 400, destination: { x: 300, y: 400 }, merged: false };
  const keys = ['cart-enemy-shadow', 'cart-ally-shadow', 'cart-enemy-floor', 'cart-ally-chassis', ...Object.keys(LORD_PORTRAITS), 'enemy-guard', 'ally-lancer', 'ally-archer', 'hero-guan-yu'];
  const art = Object.fromEntries(keys.map(key => [key, { key }])) as unknown as Art;
  const order: string[] = [];
  let anchorX = 0;
  const ctx = new Proxy({
    translate: (x: number) => { anchorX = x; },
    drawImage: (image: { key: string }) => order.push(image.key in LORD_PORTRAITS ? `lord:${anchorX}` : image.key),
    createLinearGradient: () => ({ addColorStop() {} }),
  }, { get: (target, key) => key in target ? Reflect.get(target, key) : () => {} }) as unknown as CanvasRenderingContext2D;
  const view = { width: 720, height: 2000, dpr: 1 };
  drawField(ctx, art, state, battleLayout(view), view);
  const before = (a: string, b: string) => assert.ok(order.indexOf(a) >= 0 && order.indexOf(a) < order.indexOf(b), `${a} must precede ${b}: ${order}`);
  before('cart-enemy-shadow', 'enemy-guard');
  before('cart-ally-shadow', 'ally-archer');
  before('enemy-guard', 'cart-enemy-floor');
  before('cart-enemy-floor', `lord:${LORDS.enemy.x}`);
  before(`lord:${LORDS.enemy.x}`, 'hero-guan-yu');
  before('ally-lancer', 'hero-guan-yu');
  before('ally-archer', 'hero-guan-yu');
  assert.ok(battleLayout(view).entryRenderY('ally', entry.y, entry.entry.startY, entry.entry.mergeY) > CART_BOUNDS.enemy.y + CART_BOUNDS.enemy.h);
  before('ally-lancer', 'ally-archer');
  before('ally-archer', 'cart-ally-chassis');
  before('cart-ally-chassis', `lord:${LORDS.ally.x}`);
});


test('both portrait scales and shadow foot anchors survive the larger Lord art canvas', () => {
  const state = new BattleState(BATTLE_FORMATION);
  const view = { width: 720, height: 1600, dpr: 1 };
  const { sprite, shadow } = LORDS.ally;
  assert.equal(LORDS.enemy.y, 160);
  assert.equal(LORDS.ally.renderYOffset, -5);
  assert.equal(LORDS.enemy.renderYOffset, 0);
  const platforms = ['cart-enemy-lord-platform', 'cart-ally-lord-platform'];
  const art = Object.fromEntries([...platforms, shadow, sprite].map(key => [key, { key }])) as unknown as Art;
  const draws: { key: string; rect: number[]; translation: number[] }[] = [];
  let translation: number[] = [];
  const ctx = new Proxy({
    translate: (...xy: number[]) => { translation = xy; },
    drawImage: (image: { key: string }, ...rect: number[]) => draws.push({ key: image.key, rect, translation }),
    createLinearGradient: () => ({ addColorStop() {} }),
  }, { get: (target, key) => key in target ? Reflect.get(target, key) : () => {} }) as unknown as CanvasRenderingContext2D;
  for (const time of [0, Math.PI / 24]) {
    draws.length = 0;
    drawField(ctx, art, state, battleLayout(view), view, time);
    assert.deepEqual(draws.map(({ key }) => key), platforms.flatMap(platform => [platform, shadow, sprite]));
    const expectedSizes = [
      { team: 'enemy', height: 100, shadowFactor: .765 },
      { team: 'ally', height: 115, shadowFactor: 1 },
    ] as const;
    for (const [index, { team, height, shadowFactor }] of expectedSizes.entries()) {
      const { x, y } = LORDS[team];
      const projection = draws[index * 3 + 1], portrait = draws[index * 3 + 2];
      const foot = y + LORDS[team].renderYOffset + Math.sin(time * CART_BOUNCE.bodyAngularSpeed) * CART_BOUNCE.bodyAmplitude;
      const scale = height / 202; // Original sprite height defines the existing world scale.
      const shadowScale = 149 / 201 * 1.3 * shadowFactor;
      const w = SPRITES[shadow].w * shadowScale, h = SPRITES[shadow].h * shadowScale;
      const expectedShadow = [x - w / 2, foot - h / 2, w, h];
      assert.ok(projection.rect.every((value, i) => Math.abs(value - expectedShadow[i]) < 1e-9));
      assert.deepEqual(portrait.translation, [x, foot]);
      const frame = LORD_PORTRAITS[sprite];
      const expected = [-frame.footX * scale, -frame.footY * scale, frame.w * scale, frame.h * scale];
      assert.ok(portrait.rect.every((value, i) => Math.abs(value - expected[i]) < 1e-9));
    }
  }
});
