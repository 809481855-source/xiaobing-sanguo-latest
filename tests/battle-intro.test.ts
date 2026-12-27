import assert from 'node:assert/strict';
import test from 'node:test';
import { BATTLE_INTRO, drawBattleIntro } from '../src/battle/battle-intro.ts';
import { CART_LAYERS, HUD_SPRITES, LORD_PORTRAITS, LORD_SCALE_BASE, LORDS, SPRITES } from '../src/battle/catalog.ts';
import type { Art } from '../src/battle/art.ts';
import { CART_BOUNCE } from '../src/battle/combat/config.ts';
import { BattleGame } from '../src/battle/game.ts';
import { battleLayout } from '../src/battle/layout.ts';
import type { Control, ScreenPhase } from '../src/battle/layout.ts';

const view = { width: 720, height: 1600, dpr: 1 };
const bannerKeys = ['battle-start-base', 'battle-start-icon', 'battle-start-title'] as const;
const image = (id: string) => ({ id }) as unknown as CanvasImageSource;
const noop = () => {};
const bodyOffset = (time: number) => Math.sin((time - BATTLE_INTRO.cartReady) * CART_BOUNCE.bodyAngularSpeed) * CART_BOUNCE.bodyAmplitude;

function recorder() {
  const images: { id: string; args: number[] }[] = [];
  const labels: string[] = [];
  const ctx = new Proxy({
    drawImage: ({ id }: { id: string }, ...args: number[]) => images.push({ id, args }),
    fillText: (label: string) => labels.push(label),
    createLinearGradient: () => ({ addColorStop: noop }),
  }, { get: (target, key) => Reflect.get(target, key) ?? noop }) as unknown as CanvasRenderingContext2D;
  const clear = () => { images.length = labels.length = 0; };
  return { ctx, images, labels, clear };
}

test('assembled carts bounce before and during the banner and lords follow the platform', () => {
  const { ctx, images, clear } = recorder();
  const art = Object.fromEntries(Object.keys(SPRITES).map(id => [id, image(id)])) as Art;
  art.hud = Object.fromEntries(bannerKeys.map(id => [id, image(id)]));
  const render = (time: number, enemy = true) => {
    clear();
    drawBattleIntro(ctx, art, battleLayout(view), view, enemy, time);
    return images.map(draw => draw.id);
  };
  const lords = () => images.filter(draw => draw.id === 'lord-player');
  assert.deepEqual(render(.1).filter(id => id.startsWith('cart-') && !id.endsWith('shadow')), ['cart-enemy-floor', 'cart-ally-chassis']);
  assert.ok(render(.5).includes('cart-ally-axle'));
  render(BATTLE_INTRO.cartReady);
  assert.equal(lords().length, 0);
  for (const team of ['enemy', 'ally'] as const) {
    const parts = CART_LAYERS[team].map(({ sprite }) => {
      const { x, y, w, h } = SPRITES[sprite];
      return { id: sprite, args: [x, y, w, h] };
    });
    assert.deepEqual(images.filter(draw => draw.id.startsWith(`cart-${team}-`)), parts);
  }
  for (const time of [BATTLE_INTRO.cartReady + .1, BATTLE_INTRO.bannerStart + .4]) {
    render(time);
    const offset = bodyOffset(time);
    const targets = {
      'cart-ally-chassis': offset,
      'cart-enemy-floor': offset,
      'cart-ally-decorative-wheel': offset * CART_BOUNCE.decorativeWheelRatio,
      'cart-ally-left-wheel': 0,
      'cart-ally-right-wheel': 0,
      'cart-ally-shadow': 0,
    } as const;
    for (const [key, expected] of Object.entries(targets)) {
      const sprite = key as keyof typeof targets;
      const actual = images.find(({ id }) => id === sprite)?.args[1];
      assert.equal(actual, SPRITES[sprite].y + expected, sprite);
    }
    assert.equal(lords().length, 2);
  }
  render(BATTLE_INTRO.lordReady);
  assert.deepEqual(lords().map(draw => draw.args), ['enemy', 'ally'].map(team => {
    const lord = LORDS[team as keyof typeof LORDS];
    const portrait = LORD_PORTRAITS[lord.sprite], scale = lord.height / LORD_SCALE_BASE;
    return [lord.x - portrait.footX * scale, lord.y + lord.renderYOffset + bodyOffset(BATTLE_INTRO.lordReady) - portrait.footY * scale, portrait.w * scale, portrait.h * scale];
  }));
  const banners = (time: number) => render(time).filter(id => id.startsWith('battle-start-'));
  assert.equal(BATTLE_INTRO.cartReady, 1);
  assert.equal(BATTLE_INTRO.lordReady, 1.56);
  assert.equal(BATTLE_INTRO.end, 3.64);
  assert.equal(BATTLE_INTRO.bannerStart - BATTLE_INTRO.lordReady, 1);
  assert.deepEqual(banners(BATTLE_INTRO.lordReady), []);
  assert.deepEqual(banners(BATTLE_INTRO.bannerStart - .001), []);
  assert.deepEqual(banners(BATTLE_INTRO.bannerStart + .04), ['battle-start-base']);
  assert.deepEqual(banners(BATTLE_INTRO.bannerStart + .4), bannerKeys);
  for (const { id, args } of images.filter(draw => draw.id.startsWith('battle-start-'))) {
    const { x, y, w, h } = HUD_SPRITES[id as typeof bannerKeys[number]];
    assert.deepEqual(args, [x, y, w, h]);
  }
  assert.deepEqual(banners(BATTLE_INTRO.end), []);
  assert.ok(!render(3, false).some(id => id.startsWith('cart-enemy-')));
  assert.equal(lords().length, 1);
});

for (const mode of ['versus', 'challenge'] as const) {
  test(`${mode} intro paints both animations on every display frame and hands off to a fresh battle`, async () => {
    const { ctx, images, labels, clear } = recorder();
    const frames: ((time: number) => void)[] = [];
    let phase: ScreenPhase = 'login';
    let controls: Control[] = [];
    const game = new BattleGame({
      context: ctx, surface: { width: 720, height: 1600 }, requestFrame: fn => frames.push(fn),
      loadImage: async path => image(path), onControls: (next, screen) => { controls = next; phase = screen; },
    });
    const paint = (time: number) => {
      clear();
      const frame = frames.shift();
      assert.ok(frame, `missing frame at ${time}`);
      frame(time);
      assert.ok(frames.length <= 1);
    };
    const assertCartPose = (time: number) => {
      for (const sprite of mode === 'versus' ? ['cart-ally-chassis', 'cart-enemy-floor'] as const : ['cart-ally-chassis'] as const) {
        const y = images.find(({ id }) => id.endsWith(`/${sprite}.png`))?.args[1];
        assert.ok(y !== undefined && Math.abs(y - SPRITES[sprite].y - bodyOffset(time)) < 1e-9, `${sprite} at ${time}s`);
      }
    };
    game.resize(view);
    await game.load();
    game.act('enter');
    game.act(`mode-${mode}`);
    await game.preloadBattle();
    assert.equal(phase, 'intro');
    const state = game['activeState'];
    const combat = state.combat;
    const soldiers = combat.soldiers.length;
    paint(0);
    paint(100);
    game.act('start');
    game.act('mode-versus');
    game.act('pause');
    assert.deepEqual(controls, []);
    game.setVisible(false);
    paint(50_000);
    assert.deepEqual(frames, []);
    assert.equal(phase, 'intro');
    assert.equal(game['entranceTime'], .1);
    assert.equal(state.elapsed, 0);
    game.setVisible(true);
    const anchor = 50_100;
    paint(anchor);
    const paintIntro = (t: number) => {
      paint(anchor + t - 100);
      assert.equal(phase, 'intro');
      assert.equal(state.phase, 'ready');
      assert.equal(state.elapsed, 0);
      assert.equal(state.combat, combat);
      assert.equal(combat.soldiers.length, soldiers);
      assert.ok(!labels.includes('03:00'));
    };
    for (let t = 200; t <= 2600; t += 100) {
      paintIntro(t);
      if (t === 1100) {
        assertCartPose(t / 1000);
        assert.ok(!images.some(({ id }) => id.endsWith('/battle-start-title.png')));
      }
    }

    // Simulate a slow previous round. Its 30 Hz cap must not bleed into the intro.
    const paceOrigin = anchor + 2600;
    for (let i = 0; i < 4; i++) game['pacer'].painted(paceOrigin - (3 - i) * 17, 15, false);
    assert.equal(game['pacer'].due(paceOrigin + 1000 / 60, false), false);
    let lastTitleX = Infinity, lastTitleY = Infinity;
    for (let i = 0; i <= 108; i++) {
      const t = 2700 + i * 1000 / 120;
      paintIntro(t);
      assertCartPose(t / 1000);
      const base = images.findIndex(({ id }) => id.endsWith('/battle-start-base.png'));
      const cart = images.findIndex(({ id }) => id.endsWith('/cart-ally-chassis.png'));
      const title = images.find(({ id }) => id.endsWith('/battle-start-title.png'));
      assert.ok(base > cart && cart >= 0 && title, `cart and banner at ${t}ms`);
      if (t < 2950) assert.ok(title.args[0] < lastTitleX, 'title continues sliding in');
      if (t > 3370) assert.ok(title.args[1] < lastTitleY, 'title continues sliding out');
      [lastTitleX, lastTitleY] = title.args;
    }
    paint(anchor + 3540);
    assert.equal(phase, 'running');
    assert.equal(state.elapsed, 0);
    assert.ok(controls.some(({ action }) => action === 'pause'));
    assertCartPose(3.64);
    assert.ok(!images.some(({ id }) => id.endsWith('/battle-start-title.png')));
    if (mode === 'versus') assert.ok(labels.includes('03:00'));
    paint(anchor + 3580);
    assertCartPose(3.68);
    assert.ok(state.elapsed > 0);
  });
}
