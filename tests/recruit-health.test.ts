import assert from 'node:assert/strict';
import test from 'node:test';
import { COMBAT_STEP } from '../src/battle/combat/config.ts';
import { BATTLE_FORMATION } from './fixtures/battle.ts';
import { drawField } from '../src/battle/field.ts';
import { battleLayout } from '../src/battle/layout.ts';
import { BattleState } from '../src/battle/state.ts';
import type { Art } from '../src/battle/art.ts';
import { GENERAL_SCALE } from '../src/battle/hero-attack-atlas.ts';
import { heroFrame } from '../src/battle/hero-sprite.ts';

test('troop health bars persist for one second after each hit, independently of impact effects', () => {
  const state = new BattleState({
    soldiers: [
      { id: 'ally', team: 'ally', troop: 'guard', x: 200, y: 800, maxHp: 100 },
      { id: 'enemy', team: 'enemy', troop: 'guard', x: 500, y: 800, maxHp: 100 },
      { id: 'untouched', team: 'ally', troop: 'guard', x: 300, y: 800, maxHp: 100 },
      { id: 'general', team: 'ally', troop: 'guard', hero: 'hero-guan-yu', x: 100, y: 900, maxHp: 100 },
    ],
    carts: { ally: { ...BATTLE_FORMATION.carts.ally, cannon: undefined }, enemy: { ...BATTLE_FORMATION.carts.enemy, cannon: undefined } },
  });
  state.action('start');
  const [ally, enemy, untouched, general] = state.combat.soldiers;
  for (const unit of [ally, enemy, untouched]) unit.recruitedAt = 0;
  untouched.hp = 50;
  for (const unit of state.combat.soldiers) unit.readyAt = Infinity;
  const healthLabels: string[] = [];
  const popups: { label: string; x: number; y: number }[] = [];
  const painted: { key: string; args: number[] }[] = [];
  const art = { hud: Object.fromEntries(['troop-hp-base', 'troop-hp-loss', 'troop-hp-ally', 'troop-hp-enemy']
    .map(key => [key, { key }])) } as unknown as Art;
  const context = {
    x: 0, y: 0,
    translate(x: number, y: number) { this.x = x; this.y = y; },
    strokeText(label: string) { if (label.includes('/')) healthLabels.push(label); },
    fillText(label: string, x: number, y: number) { if (label === '25') popups.push({ label, x, y }); },
    drawImage(image: { key: string }, ...args: number[]) { painted.push({ key: image.key, args }); },
    createLinearGradient: () => ({ addColorStop() {} }),
  };
  const ctx = new Proxy(context, { get: (target, key) => key in target ? Reflect.get(target, key) : () => {} }) as unknown as CanvasRenderingContext2D;
  const view = { width: 390, height: 844, dpr: 1 };
  const draw = () => {
    healthLabels.length = 0; painted.length = 0; popups.length = 0;
    drawField(ctx, art, state, battleLayout(view), view);
    return painted.filter(({ key }) => key === 'troop-hp-ally' || key === 'troop-hp-enemy');
  };
  assert.equal(draw().length, 0);
  const hit = (...units: (typeof ally)[]) => {
    for (const unit of units) state.combat.projectiles.push({
      kind: 'shell', team: unit.team === 'ally' ? 'enemy' : 'ally', targetId: unit.id,
      x: unit.x, y: unit.y - (unit.recruitedAt === undefined ? 37 : 19), dirX: 0, dirY: 1, damage: 25, speed: 600,
    });
    state.advance(COMBAT_STEP);
  };
  const advanceTicks = (count: number) => {
    for (let i = 0; i < count; i++) state.advance(COMBAT_STEP);
  };
  const labels = () => draw().map(({ args }) => Math.round(args[2] / 42 * 100)).sort();
  hit(ally, enemy, general);
  assert.deepEqual([ally.hp, enemy.hp, general.hp], [75, 75, 75]);
  const recruitBars = draw();
  assert.deepEqual(recruitBars.map(({ key }) => key).sort(), ['troop-hp-ally', 'troop-hp-enemy']);
  assert.ok(recruitBars.every(({ args }) => args[5] < ally.y));
  assert.ok(painted.filter(({ key }) => key === 'troop-hp-loss').every(({ args }) => args[2] === 42));
  assert.equal(painted.filter(({ key }) => key === 'troop-hp-loss').length, 3, 'both recruits and the hit general show loss segments');
  assert.deepEqual(healthLabels, [], 'neither soldiers nor generals print health or ultimate progress labels');
  for (const { args } of painted.filter(({ key }) => key === 'troop-hp-base')) {
    const nearby = popups.find(({ x }) => Math.abs(x - args[4]) < 30);
    assert.ok(nearby && nearby.y + 13 < args[5], 'damage popups render above the troop bar, not inside it');
  }
  state.action('pause');
  state.advance(2);
  assert.equal(draw().length, 2);
  state.action('resume');

  advanceTicks(44);
  assert.deepEqual(labels(), [75, 75]);
  hit(ally);
  assert.ok(!state.combat.impacts.some(impact => impact.targetId === enemy.id));
  assert.deepEqual(labels(), [50, 75]);
  advanceTicks(14);
  assert.deepEqual(labels(), [50, 75]);
  advanceTicks(1);
  assert.deepEqual(labels(), [50]);
  advanceTicks(44);
  assert.deepEqual(labels(), [50]);
  advanceTicks(1);
  assert.deepEqual(labels(), []);
  assert.equal(untouched.hp, 50);

  hit(ally);
  state.combat.result = 'won';
  state.phase = 'won';
  const elapsed = state.elapsed;
  state.advance(.9);
  assert.equal(state.animating, true, 'a surviving troop health bar outlasts impact visuals');
  assert.deepEqual(labels(), [25]);
  state.advance(.11);
  assert.equal(state.animating, false);
  assert.equal(state.elapsed, elapsed);
  assert.deepEqual(labels(), []);
});

test('living generals draw 70x14 bases and 66x10 fills for both teams without labels', () => {
  const state = new BattleState({ soldiers: [
    { id: 'general', team: 'ally', troop: 'guard', hero: 'hero-guan-yu', x: 200, y: 800, maxHp: 100 },
    { id: 'opponent', team: 'enemy', troop: 'guard', hero: 'hero-zhang-fei', x: 500, y: 900, maxHp: 100 },
  ], carts: { ally: { ...BATTLE_FORMATION.carts.ally, cannon: undefined }, enemy: { ...BATTLE_FORMATION.carts.enemy, cannon: undefined } } });
  const events: string[] = [];
  const bars: { key: string; args: number[] }[] = [];
  const ctx = new Proxy({
    drawImage(image: { key: string }, ...args: number[]) {
      events.push(image.key);
      if (image.key.startsWith('cart-hp-')) bars.push({ key: image.key, args });
    },
    strokeText(label: string) { events.push(label); },
    fillText(label: string) { if (label.includes('/')) events.push(label); },
    createLinearGradient: () => ({ addColorStop() {} }),
  }, { get: (target, key) => key in target ? Reflect.get(target, key) : () => {} }) as unknown as CanvasRenderingContext2D;
  const view = { width: 390, height: 844, dpr: 1 };
  const layout = battleLayout(view);
  const keys = ['cart-hp-ally-base', 'cart-hp-ally-fill', 'cart-hp-enemy-base', 'cart-hp-enemy-fill'];
  const art = {
    'hero-guan-yu': { key: 'ally-sprite' }, 'hero-zhang-fei': { key: 'enemy-sprite' },
    hud: Object.fromEntries(keys.map(key => [key, { key }])),
  } as unknown as Art;
  const draw = () => {
    events.length = 0;
    bars.length = 0;
    drawField(ctx, art, state, layout, view);
    assert.ok(events.every(label => !label.includes('/')), 'generals never print current/max health');
    return bars.map(bar => bar.key);
  };
  assert.deepEqual(draw(), []);
  state.action('start');
  const [unit, enemy] = state.combat.soldiers;
  assert.deepEqual(draw(), keys);
  assert.equal(unit.hp, unit.maxHp);
  assert.equal(enemy.hp, enemy.maxHp);
  for (const [i, general] of [unit, enemy].entries()) {
    const [x, y, w, h] = bars[2 * i].args.slice(4);
    assert.deepEqual([x, w, h], [general.x - 35, 70, 14]);
    assert.ok(general.hero);
    const frame = heroFrame(art, general.hero);
    const spriteTop = general.y - (frame.footY - frame.topY) * frame.scale * GENERAL_SCALE;
    assert.ok(Math.abs(spriteTop - (y + h) - 6) < 1e-9);
    assert.deepEqual(bars[2 * i + 1].args.slice(4), [x + 2, y + 2, 66, 10]);
  }

  unit.hp = 50;
  unit.mode = 'windup';
  unit.aimX = 1;
  unit.aimY = 0;
  state.combat.impacts.push({ targetId: unit.id, target: 'soldier', team: 'enemy', x: 200, y: 800, at: 0, damage: 25 });
  assert.deepEqual(draw(), keys);
  assert.ok(events.indexOf('ally-sprite') >= 0 && events.indexOf('ally-sprite') < events.indexOf('25'));
  assert.ok(events.indexOf('cart-hp-ally-fill') < events.indexOf('25'), 'the unit paints its bar before its own damage');
  assert.ok(events.indexOf('25') < events.indexOf('cart-hp-enemy-base'), "the front general's bar paints over the back general's damage");
  const [x, y, w, h] = bars[0].args.slice(4);
  assert.ok(Math.abs(x + w / 2 - 197) < 1e-9);
  const allyFrame = heroFrame(art, unit.hero!);
  const allyTop = 800 - (allyFrame.footY - allyFrame.topY) * allyFrame.scale * GENERAL_SCALE;
  assert.ok(Math.abs(y + h - (allyTop - 6)) < 1e-9);
  assert.deepEqual(bars[1].args, [0, 0, 105, 14, x + 2, y + 2, 33, 10]);

  unit.hp = unit.maxHp;
  enemy.hp = 0;
  enemy.fallAt = state.elapsed;
  assert.deepEqual(draw(), keys.slice(0, 2), 'healed generals retain the bar, fallen generals lose it');
});
