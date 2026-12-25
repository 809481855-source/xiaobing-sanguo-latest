import { NEW_RECRUIT_WALK_SOURCES, WALK_BY_DIRECTION } from '../src/battle/new-recruits.ts';
import { runtimeAtlas } from '../src/battle/trimmed-atlas.ts';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { SOLDIERS, SPRITES, TEAMS } from '../src/battle/art.ts';
import type { Art } from '../src/battle/art.ts';
import { COMBAT_STEP, STRIKE_TIME, TROOP_FALL_TIME } from '../src/battle/combat/config.ts';
import { BATTLE_FORMATION } from './fixtures/battle.ts';
import { drawField } from '../src/battle/field.ts';
import { battleLayout } from '../src/battle/layout.ts';
import { BattleState } from '../src/battle/state.ts';
import { TROOP_BODY_HEIGHT, TROOP_LEGACY_BODY } from '../src/battle/troop-attack-atlas.ts';
import { HERO_SOURCE_BODY, heroSourceEyeHeight } from '../src/battle/hero-attack-atlas.ts';
import { heroFrame } from '../src/battle/hero-sprite.ts';
import { troopPose, WALK_FRAMES } from '../src/battle/troop-animation.ts';

const view = { width: 390, height: 844, dpr: 1 };
function example() {
  const state = new BattleState({
    carts: {
      ally: { ...BATTLE_FORMATION.carts.ally, cannon: undefined },
      enemy: { ...BATTLE_FORMATION.carts.enemy, cannon: undefined },
    },
    soldiers: SOLDIERS.map((troop, i) => ({ id: troop, troop, team: 'ally', x: 155 + i * 135, y: 900 })),
  });
  state.action('start');
  return state;
}

function recorder(art: Art = { troopMotion: Object.fromEntries(SOLDIERS.map(troop => [`ally-${troop}`, { key: troop }])) } as unknown as Art) {
  const draws: { key: string; x: number; y: number; turn: number; alpha: number; args: number[] }[] = [];
  const ctx = new Proxy({
    x: 0, y: 0, turn: 0, globalAlpha: 1,
    translate(x: number, y: number) { this.x = x; this.y = y; },
    rotate(angle: number) { this.turn = angle; },
    drawImage(image: { key: string }, ...args: number[]) {
      draws.push({ key: image.key, x: this.x, y: this.y, turn: this.turn, alpha: this.globalAlpha, args });
    },
    createLinearGradient: () => ({ addColorStop() {} }),
  }, { get: (target, key) => key in target ? Reflect.get(target, key) : () => {} }) as unknown as CanvasRenderingContext2D;
  return (state: BattleState) => {
    draws.length = 0;
    drawField(ctx, art, state, battleLayout(view), view);
    return draws.slice();
  };
}

test('current walk sources and packed pages exist for each registered direction', () => {
  assert.ok(NEW_RECRUIT_WALK_SOURCES.length >= 40);
  for (const [, path] of NEW_RECRUIT_WALK_SOURCES) {
    const source = readFileSync(new URL('../' + path, import.meta.url));
    const page = readFileSync(new URL('../' + runtimeAtlas(path), import.meta.url));
    assert.ok(source.readUInt32BE(16) > 0 && source.readUInt32BE(20) > 0);
    assert.ok(page.readUInt32BE(16) > 0 && page.readUInt32BE(20) > 0);
  }
  for (const dirs of Object.values(WALK_BY_DIRECTION)) assert.equal(Object.keys(dirs).length, 8);
});

test('both sides render legacy troops at the normalized 76.5% body height without scaling heroes', () => {
  const state = new BattleState({
    carts: BATTLE_FORMATION.carts,
    soldiers: [
      { id: 'regular', team: 'ally', troop: 'archer', x: 200, y: 800 },
      { id: 'recruit', team: 'enemy', troop: 'guard', x: 350, y: 800 },
      { id: 'hero', team: 'ally', troop: 'guard', hero: 'hero-guan-yu', x: 500, y: 800 },
    ],
  });
  state.action('start');
  state.combat.soldiers[1].recruitedAt = 0;
  const draw = recorder({
    troopMotion: { 'ally-archer': { key: 'ally-archer' } },
    'enemy-guard': { key: 'enemy-guard' },
    'hero-guan-yu': { key: 'hero-guan-yu' },
  } as unknown as Art);
  const shots = draw(state);
  for (const [key, troop] of [['ally-archer', 'archer'], ['enemy-guard', 'guard']] as const) {
    const { w, h } = SPRITES[key];
    const { topY, footY } = TROOP_LEGACY_BODY[troop];
    const scale = TROOP_BODY_HEIGHT * .765 / (footY - topY);
    const rect = shots.find(item => item.key === key)?.args.slice(-4);
    assert.ok(rect);
    for (const [i, value] of [-w * scale / 2, -footY * scale, w * scale, h * scale].entries()) {
      assert.ok(Math.abs(rect[i] - value) < 1e-8);
    }
  }
  const frame = heroFrame({}, 'hero-guan-yu');
  const heroRect = shots.find(item => item.key === 'hero-guan-yu')?.args.slice(-4);
  assert.ok(heroRect);
  const eyes = HERO_SOURCE_BODY['hero-guan-yu']!.fallbackEyeY;
  assert.ok(Math.abs(heroRect[3] * (frame.footY - eyes) / frame.h - heroSourceEyeHeight('hero-guan-yu')! * .7) < 1e-8);
});

test('real movement selects marching frames and pauses without advancing poses', () => {
  const state = example();
  const draw = recorder();
  assert.ok(draw(state).every(item => item.args[0] === 0));
  state.advance(.1);
  const first = draw(state);
  assert.equal(first.length, 4);
  assert.ok(first.every(item => item.args.length === 8 && item.args[0] > 0));
  state.advance(.1);
  const next = draw(state);
  assert.notDeepEqual(first.map(item => item.args[0]), next.map(item => item.args[0]));
  assert.ok(state.combat.soldiers.every(unit => (unit.walkDistance ?? 0) > 0));
  state.action('pause');
  state.advance(.25);
  assert.deepEqual(draw(state), next);
});

test('melee attacks lunge after anticipation and bowstrings release with backward recoil', () => {
  for (const unit of example().combat.soldiers) {
    unit.aimX = 1;
    unit.aimY = 0;
    unit.mode = 'windup';
    unit.swingAt = 1;
    const ready = troopPose(unit, 1 - unit.stats.windup);
    const charge = troopPose(unit, 1 - .02);
    assert.equal(ready.dx, 0);
    assert.ok(charge.dx < 0 && charge.sy < 1);
    unit.mode = 'idle';
    unit.strikeUntil = 1 + STRIKE_TIME;
    const released = troopPose(unit, 1);
    if (unit.troop === 'archer') {
      assert.ok(charge.bowDraw > .9 && released.bowDraw < .2 && released.dx < 0);
    } else {
      assert.ok(released.dx > -charge.dx && released.tilt > 0);
    }
    assert.deepEqual(troopPose(unit, 1 + STRIKE_TIME), ready);
  }
});

test('a finishing hit renders the troop falling and fading while combat remains settled', () => {
  const state = example();
  const [unit] = state.combat.soldiers;
  const draw = recorder();
  state.combat.projectiles.push({ kind: 'shell', team: 'enemy', targetId: unit.id, x: unit.x, y: unit.y - 37, dirX: 0, dirY: 1, speed: 1e6, damage: unit.hp });
  state.advance(COMBAT_STEP);
  state.combat.result = 'won';
  state.phase = 'won';
  const elapsed = state.elapsed;
  const frame = () => draw(state).find(item => item.key === unit.troop);
  assert.equal(frame()?.turn, 0);
  state.advance(TROOP_FALL_TIME * .45);
  const tipping = frame()!;
  assert.ok(Math.abs(tipping.turn) > .8 && tipping.alpha === 1);
  state.advance(TROOP_FALL_TIME * .37);
  const fading = frame()!;
  assert.ok(fading.alpha > 0 && fading.alpha < 1);
  state.advance(TROOP_FALL_TIME * .22);
  assert.equal(frame(), undefined);
  assert.equal(state.elapsed, elapsed);
  assert.equal(unit.hp, 0);
});

test('all small troops share one fixed ground projection across sizes, frames and hit reactions', () => {
  const state = new BattleState({
    carts: BATTLE_FORMATION.carts,
    soldiers: TEAMS.flatMap((team, row) => SOLDIERS.map((troop, col) =>
      ({ id: `${team}-${troop}`, troop, team, x: 150 + col * 135, y: 700 + row * 200 }))),
  });
  state.action('start');
  const units = state.combat.soldiers;
  units[1].airborne = true;
  units[4].elite = true;
  const shadows: { rect: number[]; alpha: number }[] = [];
  const ctx = new Proxy({
    fillStyle: '', globalAlpha: 1,
    ellipse(...rect: number[]) { if (this.fillStyle === '#392b23') shadows.push({ rect, alpha: this.globalAlpha }); },
    createLinearGradient: () => ({ addColorStop() {} }),
  }, { get: (target, key) => key in target ? Reflect.get(target, key) : () => {} }) as unknown as CanvasRenderingContext2D;
  const art = { troopMotion: Object.fromEntries(units.map(unit => [`${unit.team}-${unit.troop}`, {}])) } as unknown as Art;
  const paint = (time: number) => {
    shadows.length = 0;
    drawField(ctx, art, { ...state, phase: 'running', elapsed: time, debrisTime: time, compactEffects: false }, battleLayout(view), view);
    assert.equal(shadows.length, units.length);
    for (const [i, unit] of units.entries()) {
      assert.deepEqual(shadows[i].rect, [unit.x + (unit.airborne ? 6 : 0), unit.y + 2, 24, 7, 0, 0, Math.PI * 2]);
    }
  };
  paint(1);
  assert.ok(shadows.every(shadow => shadow.alpha === .22));
  for (const unit of units) Object.assign(unit, { mode: 'chasing', walkDistance: 8 });
  paint(1.1);
  for (const unit of units) Object.assign(unit, { walkDistance: 24 });
  paint(1.2);
  for (const unit of units) Object.assign(unit, { mode: 'windup', swingAt: 1.36 });
  paint(1.3);
  for (const unit of units) Object.assign(unit, { mode: 'idle', swingAt: undefined, strikeUntil: 1.4 + STRIKE_TIME });
  paint(1.4);
  for (const unit of units) Object.assign(unit, { knockback: { at: 1.5, dirX: 1, dirY: 0 } });
  paint(1.6);
  assert.ok(shadows.every(shadow => shadow.alpha === .22));
  for (const unit of units) Object.assign(unit, { hp: 0, fallAt: 2, mode: 'fallen' });
  paint(2 + TROOP_FALL_TIME * .85);
  assert.ok(shadows.every(shadow => shadow.alpha > 0 && shadow.alpha < .22));
});
