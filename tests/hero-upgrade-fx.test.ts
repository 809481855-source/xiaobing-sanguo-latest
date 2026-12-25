import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import type { Art } from '../src/battle/art.ts';
import { GENERAL_SLOTS, HUD_SPRITES } from '../src/battle/catalog.ts';
import { createBattleFormation } from '../src/battle/combat/formation.ts';
import { heroSlotFootprint } from '../src/battle/hero-slot-footprint.ts';
import { HERO_CARD_ACTIONS } from '../src/battle/combat/player-progression.ts';
import { drawHeroUpgradeGround, drawHeroUpgradeSweep, heroSlotSweepAt } from '../src/battle/hero-summon-fx.ts';
import { BattleState } from '../src/battle/state.ts';
import { ChallengeState } from '../src/challenge/state.ts';
import { RUNTIME_RESOURCES } from '../src/resources.ts';

const green = {} as CanvasImageSource, gold = {} as CanvasImageSource;
const art: Art = { hud: { 'hero-summon-fx': green, 'hero-upgrade-fx': gold } };
const modes = [() => new BattleState(createBattleFormation(() => .3, null, true), () => () => .3),
  () => new ChallengeState(() => .3, true)] as const;

test('only a successful upgrade card awards the picked hero a gold sweep in both modes', () => {
  for (const make of modes) {
    const state = make(); state.action('start');
    assert.equal(state.action('refresh-heroes'), true);
    assert.equal(state.action('hero-card-1'), true);
    for (let i = 0; i < 6; i++) state.advance(.25);
    const p = state.combat.progression!, unit = state.combat.soldiers.find(s => s.id === 'ally-general-3')!;
    const oldEnteredAt = unit.enteredAt;
    p.coins = 175;
    assert.equal(unit.heroLevel ?? 1, 1);
    assert.equal(unit.heroUpgradedAt, undefined);
    assert.equal(heroSlotSweepAt(unit, state.elapsed, art), undefined);
    assert.notEqual(state.action('hero-card-1'), true, 'cannot play an upgrade without an open card');
    assert.equal(state.action('refresh-heroes'), true);
    assert.equal(unit.heroUpgradedAt, undefined, 'opening refresh offers is not an upgrade');
    const i = p.cards.findIndex(c => c.kind === 'upgrade' && c.slotId === unit.id);
    assert.ok(i >= 0);
    assert.equal(state.action(HERO_CARD_ACTIONS[i]), true);
    assert.equal(unit.heroLevel, 2);
    assert.equal(unit.heroUpgradedAt, state.elapsed);
    assert.equal(unit.enteredAt, oldEnteredAt, 'a living hero is not respawned');
    assert.deepEqual(heroSlotSweepAt(unit, state.elapsed, art), { age: 0, tone: 'upgrade' });
    assert.ok(state.combat.soldiers.every(s => s === unit || s.heroUpgradedAt === undefined));
    state.action('pause'); state.advance(.3);
    assert.deepEqual(heroSlotSweepAt(unit, state.elapsed, art), { age: 0, tone: 'upgrade' });
    assert.equal(heroSlotSweepAt(unit, unit.heroUpgradedAt! + .72, art), undefined);
  }
});

test('a same-tick upgrade replaces rather than stacks the green effect', () => {
  const entered = { enteredAt: 1, heroSummonedAt: 1 };
  assert.deepEqual(heroSlotSweepAt(entered, 1, art), { age: 0, tone: 'summon' });
  assert.deepEqual(heroSlotSweepAt({ ...entered, heroUpgradedAt: 1 }, 1, art), { age: 0, tone: 'upgrade' });
  assert.equal(heroSlotSweepAt({ ...entered, enteredAt: 1.6 }, 1.6, art), undefined);
});

test('the original gold upgrade retains its own atlas and projected sweep geometry', async () => {
  const recolor = HUD_SPRITES['hero-upgrade-fx'];
  const path = 'assets/battle/hud/' + recolor.file;
  assert.ok(RUNTIME_RESOURCES.some(r => r.path === path && r.mime === 'image/png'));
  const png = await readFile(new URL('../' + path, import.meta.url));
  assert.equal(png[25], 6);
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [448, 336]);
  const slot = GENERAL_SLOTS.find(s => s.id === 'ally-general-3')!;
  const frames: { image: CanvasImageSource; rect: number[]; alpha: number }[] = [];
  const ctx = new Proxy({ globalAlpha: 1,
    drawImage(image: CanvasImageSource, ...rect: number[]) { frames.push({ image, rect, alpha: this.globalAlpha }); },
  }, { get: (o, k) => Reflect.get(o, k) ?? (() => {}) }) as unknown as CanvasRenderingContext2D;
  drawHeroUpgradeGround(ctx, art, slot, .075, 'back');
  drawHeroUpgradeGround(ctx, art, slot, .075, 'front');
  const pad = heroSlotFootprint(slot);
  assert.equal(frames.length, 2);
  assert.ok(frames.every(frame => frame.image === gold));
  assert.equal(frames[0].rect[4] + frames[0].rect[6] / 2, pad.x);
  assert.equal(frames[1].rect[5], pad.y);
  let last = pad.y;
  for (const t of [.15, .28, .43]) {
    frames.length = 0;
    drawHeroUpgradeSweep(ctx, art, slot, t, 'back');
    drawHeroUpgradeSweep(ctx, art, slot, t, 'front');
    assert.equal(frames.length, 2);
    assert.ok(frames.every(frame => frame.image === gold));
    const [far, near] = frames.map(f => f.rect);
    assert.equal(far[4] + far[6] / 2, pad.x);
    assert.equal(near[5], far[5] + far[7]);
    assert.ok(near[5] < last);
    assert.ok(Math.abs(far[6] / (far[7] + near[7]) - pad.w / pad.h) < 1e-9);
    last = near[5];
  }
  frames.length = 0;
  drawHeroUpgradeGround(ctx, art, slot, .57, 'front');
  drawHeroUpgradeSweep(ctx, art, slot, .52, 'front');
  assert.equal(frames.length, 1, 'only the original low flecks remain after the gold sweep');
  assert.ok(frames.every(frame => frame.image === gold));
});
