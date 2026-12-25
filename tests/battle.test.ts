import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { CART_BOUNDS, CART_LAYERS, DESIGN, HERO_DIRECTION_FRAMES, SPRITES } from '../src/battle/art.ts';
import type { Art } from '../src/battle/art.ts';
import { GENERAL_SLOTS } from '../src/battle/combat/formation.ts';
import { drawField } from '../src/battle/field.ts';
import { backingSize, battleLayout, contains } from '../src/battle/layout.ts';
import type { Phase } from '../src/battle/layout.ts';
import { BattleState } from '../src/battle/state.ts';

test('all general slots render throughout battle independently of summoned or fallen generals', () => {
  const state = new BattleState();
  const view = { width: 390, height: 844, dpr: 1 };
  const layout = battleLayout(view);
  const slot = {} as CanvasImageSource;
  const placements: number[][] = [];
  const ctx = new Proxy({
    drawImage: (image: CanvasImageSource, ...rect: number[]) => {
      if (image === slot) placements.push(rect);
    },
    createLinearGradient: () => ({ addColorStop() {} }),
  }, { get: (target, key) => key in target ? Reflect.get(target, key) : () => {} }) as unknown as CanvasRenderingContext2D;
  const check = () => {
    placements.length = 0;
    drawField(ctx, { hud: { 'hero-slot': slot } }, state, layout, view);
    assert.deepEqual(placements, GENERAL_SLOTS.map(({ rect: { x, y, w, h } }) => [x, y, w, h]));
  };
  check();
  state.action('start');
  check();
  for (let i = 0; i < 4; i++) state.advance(.25);
  check();
  state.action('pause');
  check();
  state.action('resume');
  for (let i = 0; i < 36; i++) state.advance(.25);
  for (const unit of state.combat.soldiers) if (unit.hero) { unit.hp = 0; unit.fallAt = state.elapsed; }
  check();
  state.combat.carts.enemy.hp = 0;
  state.advance(.25);
  assert.equal(state.phase, 'won');
  check();
});

test('every sprite matches its recorded size and the original poses fit the canvas', () => {
  assert.deepEqual(DESIGN, { width: 720, height: 1600 });
  assert.equal(Object.keys(SPRITES).length, 32 + CART_LAYERS.ally.length + CART_LAYERS.enemy.length + Object.keys(HERO_DIRECTION_FRAMES).length);
  for (const [key, meta] of Object.entries(SPRITES)) {
    if (/^(ally|enemy)-(cavalry|archer|lancer|guard)$/.test(key)) continue; // Retired sprites are no longer runtime assets.
    const art = readFileSync(new URL(`../assets/battle/${meta.file}`, import.meta.url));
    assert.equal(art.readUInt32BE(16), meta.w);
    assert.equal(art.readUInt32BE(20), meta.h);
    assert.ok(meta.x >= 0 && meta.x + meta.w <= DESIGN.width);
    assert.ok(meta.y >= 0 && meta.y + meta.h <= DESIGN.height);
  }
});

test('cart composites retain their old sort geometry without a texture file', () => {
  assert.deepEqual(CART_BOUNDS, {
    ally: { x: 42, y: 1215, w: 518, h: 371 },
    enemy: { x: 99, y: 71, w: 426, h: 340 },
  });
  for (const file of ['cart-ally.png', 'cart-enemy.png', 'hero-reference.png', 'bones.png']) {
    assert.throws(() => readFileSync(new URL(`../assets/battle/${file}`, import.meta.url)), { code: 'ENOENT' });
  }
});

test('all rendered cart layers exist, are unique, and keep the structural parts attached', () => {
  const fixed = {
    ally: ['shadow', 'right-strut', 'chassis', 'axle', 'decorative-wheel', 'left-wheel', 'right-wheel', 'spike', 'floor', 'lord-platform', 'left-wing', 'right-wing', 'left-cannon', 'right-cannon'],
    enemy: ['shadow', 'floor', 'chassis', 'rear-frame', 'right-bow', 'left-bow', 'gear', 'left-cannon', 'chimneys', 'lord-platform', 'front-housing'],
  };
  for (const team of ['ally', 'enemy'] as const) {
    const layers = CART_LAYERS[team];
    assert.ok(layers.every(({ sprite }) => Object.hasOwn(SPRITES, sprite) && sprite.startsWith(`cart-${team}-`)));
    assert.equal(new Set(layers.map(({ sprite }) => sprite)).size, layers.length);
    assert.deepEqual(layers.filter(({ drops }) => !drops).map(({ sprite }) => sprite), fixed[team].map(part => `cart-${team}-${part}`));
  }
  assert.deepEqual(CART_LAYERS.ally.filter(layer => layer.drops).map(layer => layer.sprite), ['cart-ally-left-armor', 'cart-ally-mace']);
  assert.deepEqual(CART_LAYERS.enemy.filter(layer => layer.drops).map(layer => layer.sprite), ['cart-enemy-front-armor', 'cart-enemy-tank', 'cart-enemy-shield']);
});

test('short, long and foldable windows retain complete field and safe touch controls', () => {
  const phases: Phase[] = ['ready', 'arranging', 'running', 'paused', 'won', 'lost', 'draw'];
  for (const [width, height] of [[280, 510], [320, 568], [360, 640], [360, 720], [390, 844], [360, 800], [360, 840], [720, 900]]) {
    const insets = { top: 29, right: 2, bottom: 22, left: 2 };
    const capsule = { x: width - 96, y: 32, w: 88, h: 32 };
    const layout = battleLayout({ width, height, dpr: 3, insets, capsule });
    assert.ok(layout.field.x >= -1e-6 && layout.field.x + layout.field.w <= width + 1e-6);
    assert.ok(layout.field.y >= -1e-6 && layout.field.y + layout.field.h <= height + 1e-6);
    assert.ok(Math.abs(layout.field.w / layout.field.h - 720 / 1600) < 1e-6);
    const point = layout.toScreen(360, 950);
    const world = layout.toWorld(point.x, point.y);
    assert.ok(Math.abs(world.x - 360) < 1e-6 && Math.abs(world.y - 950) < 1e-6);
    for (const phase of phases) for (const { rect: r } of layout.controls(phase)) {
      assert.ok(r.x >= insets.left && r.x + r.w <= width - insets.right);
      assert.ok(r.y >= insets.top && r.y + r.h <= height - insets.bottom);
      assert.ok(r.h >= 48 && r.w >= 48);
      assert.ok(contains(r, { x: r.x + r.w / 2, y: r.y + r.h / 2 }));
      assert.ok(r.x + r.w <= capsule.x || r.x >= capsule.x + capsule.w ||
        r.y + r.h <= capsule.y || r.y >= capsule.y + capsule.h);
    }
    const lineup = layout.controls('arranging', { names: ['甲', '乙', '丙', '丁', '戊'], selected: 1 });
    assert.equal(lineup.filter(ctl => ctl.pressed).length, 1);
    assert.equal(lineup[1].label, '2号位 · 乙');
    for (let index = 0; index < lineup.length; index++) {
      const { rect } = lineup[index];
      assert.ok(contains(layout.board, { x: rect.x, y: rect.y }));
      assert.ok(contains(layout.board, { x: rect.x + rect.w, y: rect.y + rect.h }));
      for (const { rect: other } of lineup.slice(index + 1)) {
        assert.ok(rect.x + rect.w <= other.x || other.x + other.w <= rect.x ||
          rect.y + rect.h <= other.y || other.y + other.h <= rect.y);
      }
    }
  }
});

test('canvas pixel size preserves high DPR on mobile and caps large surfaces', () => {
  assert.deepEqual(backingSize({ width: 390, height: 844, dpr: 3 }), { w: 1170, h: 2532 });
  const large = backingSize({ width: 1024, height: 1366, dpr: 3 });
  assert.ok(Math.abs(large.w / large.h - 1024 / 1366) < .002);
  assert.ok(large.w * large.h < 3_205_000);
});


test('rear arrivals begin outside the real viewport even on very tall screens', () => {
  for (const [width, height] of [[390, 844], [280, 1050], [460, 580]]) {
    const layout = battleLayout({ width, height, dpr: 2 });
    const startAlly = DESIGN.height + 58;
    const startEnemy = -58;
    const drawAlly = layout.entryRenderY('ally', startAlly, startAlly, 1205);
    const drawEnemy = layout.entryRenderY('enemy', startEnemy, startEnemy, 420);
    assert.ok(layout.toScreen(96, drawAlly - 49).y > height, 'even the tallest recruit sprite starts offscreen');
    assert.ok(layout.toScreen(96, drawEnemy).y < 0);
    assert.equal(layout.entryRenderY('ally', 1205, startAlly, 1205), 1205);
    assert.equal(layout.entryRenderY('enemy', 420, startEnemy, 420), 420);
  }
});
