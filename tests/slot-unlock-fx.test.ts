import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { GENERAL_SLOTS, HUD_SPRITES } from '../src/battle/catalog.ts';
import { createBattleFormation } from '../src/battle/combat/formation.ts';
import { LORD_UPGRADE_COST, SLOT_UNLOCK_ORDER } from '../src/battle/combat/player-progression.ts';
import type { SlotUnlock } from '../src/battle/combat/player-progression.ts';
import { battleLayout } from '../src/battle/layout.ts';
import { drawSlotUnlockGround, drawSlotUnlockOverlay } from '../src/battle/slot-unlock-fx.ts';
import { BattleState } from '../src/battle/state.ts';
import { ChallengeState } from '../src/challenge/state.ts';
import { RUNTIME_RESOURCES } from '../src/resources.ts';

const modes = [() => new BattleState(createBattleFormation(() => .3, null, true), () => () => .3),
  () => new ChallengeState(() => .3, true)] as const;

test('only a successful paid upgrade records the actual slot in both modes', () => {
  for (const make of modes) {
    const state = make();
    state.action('start');
    state.advance(.25);
    const p = state.combat.progression!;
    assert.deepEqual(p.slotUnlocks, [], 'the central starting slot is not an upgrade');
    p.coins = LORD_UPGRADE_COST - 1;
    assert.notEqual(state.action('upgrade-lord'), true);
    assert.deepEqual(p.slotUnlocks, []);
    p.coins = LORD_UPGRADE_COST * 6;
    for (const [index, slotNumber] of SLOT_UNLOCK_ORDER.slice(1).entries()) {
      assert.equal(state.action('upgrade-lord'), true);
      assert.deepEqual(p.slotUnlocks[index], { at: state.elapsed, slotNumber });
      assert.equal(p.isSlotOpen(slotNumber), true);
      assert.ok(!state.combat.soldiers.some(s => s.id === `ally-general-${slotNumber}`), 'opening is not recruitment');
      state.advance(.05);
    }
    assert.notEqual(state.action('upgrade-lord'), true);
    assert.equal(p.slotUnlocks.length, 4);
    const at = state.elapsed;
    state.action('pause');
    state.advance(.4);
    assert.equal(state.elapsed, at, 'the shared visual clock freezes on pause');
    assert.notEqual(state.action('upgrade-lord'), true);
    assert.equal(p.slotUnlocks.length, 4);
    const fresh = make();
    fresh.action('start');
    assert.deepEqual(fresh.combat.progression!.slotUnlocks, []);
  }
});

test('VFX Studio atlas is bundled as a four-stage RGBA HUD texture', async () => {
  const atlas = HUD_SPRITES['slot-unlock-fx'];
  assert.match(atlas.imageJob, /^[0-9a-f]{32}$/);
  const path = 'assets/battle/hud/' + atlas.file;
  const png = await readFile(new URL('../' + path, import.meta.url));
  assert.equal(png.toString('ascii', 12, 16), 'IHDR');
  assert.equal(png[25], 6);
  assert.equal(png.readUInt32BE(16), atlas.cell * atlas.frames);
  assert.equal(png.readUInt32BE(20), atlas.cell * 4);
  assert.ok(RUNTIME_RESOURCES.some(entry => entry.path === path && entry.group === 'battle'));
});

test('gold starts at the HUD button, then lands on the painted rim and expires', () => {
  const image = {} as CanvasImageSource;
  const art = { hud: { 'slot-unlock-fx': image } };
  const draws: number[][] = [];
  const positions: number[][] = [];
  const labels: string[] = [];
  const ctx = new Proxy({ drawImage(img: CanvasImageSource, ...r: number[]) { assert.equal(img, image); draws.push(r); },
    translate(x: number, y: number) { positions.push([x, y]); }, fillText(label: string) { labels.push(label); } }, {
    get: (o, k) => Reflect.get(o, k) ?? (() => {}),
  }) as unknown as CanvasRenderingContext2D;
  const view = { width: 360, height: 820, dpr: 1, insets: { left: 6, right: 6, top: 20, bottom: 10 } };
  const layout = battleLayout(view), face = { x: 10, y: 743, w: 88, h: 49 };
  for (const slotNumber of SLOT_UNLOCK_ORDER.slice(1)) {
    const event: SlotUnlock = { at: 3, slotNumber };
    const slot = GENERAL_SLOTS.find(s => s.team === 'ally' && s.number === slotNumber)!;
    const fxX = slot.x - 2.0625, fxY = slot.y + .4375;
    draws.length = positions.length = labels.length = 0;
    drawSlotUnlockGround(ctx, art, [event], 3.2);
    assert.equal(draws.length, 0, 'no world flash before the light reaches the slot');
    drawSlotUnlockOverlay(ctx, art, [event], 3.01, layout, view, face);
    assert.deepEqual(positions[0], [face.x + .85 * face.w, face.y + .1 * face.h]);
    draws.length = 0;
    drawSlotUnlockGround(ctx, art, [event], 3.54);
    const [far, near] = draws;
    assert.ok(far && near);
    assert.equal(far[4] + far[6] / 2, fxX);
    assert.equal(near[5], fxY);
    assert.ok(Math.abs(far[6] / (far[7] + near[7]) - 76 / 51) < 1e-9);
    drawSlotUnlockOverlay(ctx, art, [event], 3.54, layout, view, face);
    assert.deepEqual(labels, ['坑位已解锁']);
    draws.length = labels.length = 0;
    drawSlotUnlockGround(ctx, art, [event], 4);
    drawSlotUnlockOverlay(ctx, art, [event], 4, layout, view, face);
    assert.equal(draws.length + labels.length, 0);
  }
});
