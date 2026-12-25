import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import type { Art } from '../src/battle/art.ts';
import { GENERAL_SLOTS, HUD_SPRITES } from '../src/battle/catalog.ts';
import { createBattleFormation } from '../src/battle/combat/formation.ts';
import { HERO_CARD_ACTIONS } from '../src/battle/combat/player-progression.ts';
import { heroSlotFootprint } from '../src/battle/hero-slot-footprint.ts';
import { drawHeroSummon, heroSlotSweepAt, heroSummonAlpha, HERO_SUMMON_FX_TIME } from '../src/battle/hero-summon-fx.ts';
import { BattleState } from '../src/battle/state.ts';
import { ChallengeState } from '../src/challenge/state.ts';
import { RUNTIME_RESOURCES } from '../src/resources.ts';

const modes = [() => new BattleState(createBattleFormation(() => .3, null, true), () => () => .3),
  () => new ChallengeState(() => .3, true)] as const;

test('versus and challenge mark true deployments and recruits; an empty yellow unlock or a revive is not a summon', () => {
  for (const make of modes) {
    const state = make(); state.action('start');
    assert.equal(state.action('refresh-heroes'), true);
    assert.equal(state.action('hero-card-1'), true);
    for (let i = 0; i < 4; i++) state.advance(.25);
    const p = state.combat.progression!;
    const initial = state.combat.soldiers.find(s => s.id === 'ally-general-3')!;
    assert.ok(initial.heroSummonedAt !== undefined && initial.heroSummonedAt === initial.enteredAt);
    const start = initial.heroSummonedAt;
    p.coins = 250;
    assert.equal(state.action('upgrade-lord'), true);
    assert.equal(state.combat.soldiers.find(x => x.id === 'ally-general-2'), undefined);
    assert.equal(state.action('refresh-heroes'), true);
    const recruit = p.cards.findIndex(c => c.kind === 'recruit');
    assert.ok(recruit >= 0);
    assert.equal(state.action(HERO_CARD_ACTIONS[recruit]), true);
    const newHero = state.combat.soldiers.find(s => s.id === 'ally-general-2')!;
    assert.equal(newHero.heroSummonedAt, state.elapsed);
    assert.equal(newHero.enteredAt, newHero.heroSummonedAt);
    state.advance(.25);
    initial.hp = 0; initial.fallAt = state.elapsed;
    assert.equal(state.action('refresh-heroes'), true);
    const revive = p.cards.findIndex(c => c.slotId === initial.id && c.kind === 'upgrade');
    assert.ok(revive >= 0);
    assert.equal(state.action(HERO_CARD_ACTIONS[revive]), true);
    assert.ok(initial.hp > 0);
    assert.equal(initial.enteredAt, state.elapsed);
    assert.equal(initial.heroSummonedAt, start, 'revival must not fake a new summon');
    const before = state.elapsed;
    state.action('pause'); state.advance(.25);
    assert.equal(state.elapsed, before);
  }
});

test('the reference-matched jade RGBA atlas is in battle resources', async () => {
  const atlas = HUD_SPRITES['hero-summon-fx'];
  const path = 'assets/battle/hud/' + atlas.file;
  assert.ok(RUNTIME_RESOURCES.some(r => r.path === path && r.mime === 'image/png'));
  const raw = await readFile(new URL('../' + path, import.meta.url));
  assert.equal(raw.toString('ascii', 12, 16), 'IHDR');
  assert.equal(raw[25], 6);
  assert.equal(raw.readUInt32BE(16), atlas.cellW * atlas.columns);
  assert.equal(raw.readUInt32BE(20), atlas.cellH * Math.ceil(atlas.frames / atlas.columns));
});

test('the green reference plays its original 30 ms frames using one registered draw', () => {
  const slot = GENERAL_SLOTS.find(s => s.id === 'ally-general-4')!;
  const pad = heroSlotFootprint(slot), atlas = HUD_SPRITES['hero-summon-fx'];
  assert.deepEqual([atlas.groundW, atlas.groundH], [pad.w, pad.h]);
  const calls: number[][] = [];
  const image = {} as CanvasImageSource;
  const art: Art = { hud: { 'hero-summon-fx': image } };
  const ctx = new Proxy({ drawImage(img: CanvasImageSource, ...rect: number[]) { assert.equal(img, image); calls.push(rect); } }, {
    get: (o, k) => Reflect.get(o, k) ?? (() => {}),
  }) as unknown as CanvasRenderingContext2D;
  assert.equal(HERO_SUMMON_FX_TIME, 1.2);
  assert.equal(atlas.frameMs, 30);
  for (const f of [0, 1, 7, 8, 24, atlas.frames - 1]) {
    const t = (f + .5) * atlas.frameMs / 1000;
    calls.length = 0;
    drawHeroSummon(ctx, art, slot, t);
    const x = (f % atlas.columns) * atlas.cellW, y = Math.floor(f / atlas.columns) * atlas.cellH;
    const dimensions = [atlas.cellW, atlas.cellH];
    const placement = [pad.x - atlas.pivotX, pad.y - atlas.pivotY, ...dimensions];
    assert.deepEqual(calls, [[x, y, ...dimensions, ...placement]]);
  }
  calls.length = 0;
  drawHeroSummon(ctx, art, slot, -1);
  drawHeroSummon(ctx, art, slot, HERO_SUMMON_FX_TIME);
  drawHeroSummon(ctx, {}, slot, .30);
  assert.deepEqual(calls, []);
  assert.equal(heroSlotSweepAt({ enteredAt: 0 }, 0, art), undefined);
  assert.equal(heroSlotSweepAt({ enteredAt: 0, heroSummonedAt: 0 }, HERO_SUMMON_FX_TIME, art), undefined);
  assert.equal(heroSummonAlpha(.10), 1);
});
