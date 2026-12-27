import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { HERO_NAMES, HUD_DIGITS, HUD_SPRITES } from '../src/battle/art.ts';
import type { Art } from '../src/battle/art.ts';
import { damageNumberStyle, drawCartHealth, drawDamageNumber, drawGeneralHealth, drawTroopHealth } from '../src/battle/battle-ui.ts';
import { COMBAT_STEP, HP_LOSS_DRAIN, HP_LOSS_HOLD } from '../src/battle/combat/config.ts';
import { applyDamage, trailingTroopHp } from '../src/battle/combat/damage.ts';
import type { Impact } from '../src/battle/combat/model.ts';
import { CombatSimulation } from '../src/battle/combat/simulation.ts';
import { LORD_SKILL_NAMES } from '../src/battle/combat/skill-presets.ts';
import { drawField } from '../src/battle/field.ts';
import { drawHud } from '../src/battle/hud.ts';
import { battleLayout, contains } from '../src/battle/layout.ts';
import { BattleState } from '../src/battle/state.ts';
import { ChallengeState } from '../src/challenge/state.ts';
import { BATTLE_FORMATION } from './fixtures/battle.ts';

const shot = (damage: number, critical = false): Impact => ({ damage, critical, at: 1, x: 320, y: 700, kind: 'melee', target: 'soldier', targetId: 'unit', team: 'ally' });

function recorder() {
  const draw: { key: string; args: number[] }[] = [];
  const labels: { value: string; x: number; y: number }[] = [];
  const art = { hud: Object.fromEntries(Object.keys(HUD_SPRITES).map(key => [key, { key }])) } as unknown as Art;
  const ctx = new Proxy({
    drawImage(image: { key: string }, ...args: number[]) { draw.push({ key: image.key, args }); },
    fillText(value: string, x: number, y: number) { labels.push({ value, x, y }); },
    createLinearGradient: () => ({ addColorStop() {} }),
  },
    { get: (target, key) => key in target ? Reflect.get(target, key) : () => {} }) as unknown as CanvasRenderingContext2D;
  return { draw, labels, art, ctx };
}

test('PSD bitmaps keep their intrinsic size and both cart bars use exact world rectangles', () => {
  for (const { file, w, h } of Object.values(HUD_SPRITES)) {
    const data = readFileSync(new URL(`../assets/battle/hud/${file}`, import.meta.url));
    assert.deepEqual([data.readUInt32BE(16), data.readUInt32BE(20)], [w, h]);
  }
  const view = { width: 360, height: 800, dpr: 3 };
  const layout = battleLayout(view);
  assert.deepEqual(layout.enemy, { x: 126.5, y: 178, w: 107, h: 9 });
  assert.deepEqual(layout.ally, { x: 126.5, y: 738, w: 107, h: 9 });
  const { draw, art, ctx } = recorder();
  drawCartHealth(ctx, art, 'enemy', layout.enemy, 30, 100);
  assert.deepEqual(draw.slice(0, 2), [
    { key: 'cart-hp-enemy-base', args: [0, 0, 214, 18, 126.5, 178, 107, 9] },
    { key: 'cart-hp-enemy-fill', args: [0, 0, 63, 14, 127.5, 179, 31.5, 7] },
  ]);
  assert.equal(draw.filter(({ key }) => key === 'battle-digits').length, 12);
});

test('damage numbers draw all six PSD styles with magnitude scaling and expire', () => {
  const { draw, art, ctx } = recorder();
  for (const critical of [false, true]) for (const [tier, value] of [5, 95, 95555].entries()) {
    const style = damageNumberStyle(value, critical);
    assert.equal(style.text, String(value));
    assert.equal(style.row, (critical ? 3 : 0) + tier);
    assert.equal(HUD_DIGITS.rows[style.row].size, (critical ? [24, 27, 30] : [22, 26, 28])[tier]);
    draw.length = 0;
    drawDamageNumber(ctx, art, shot(value, critical), 1.15);
    assert.equal(draw.filter(({ key }) => key === 'battle-digits').length, String(value).length * 2);
    const scale = 1.4 * style.sizeScale;
    const icon = draw.find(({ key }) => key.startsWith('critical-icon'));
    assert.equal(icon?.key, critical ? `critical-icon-${tier + 1}` : undefined);
    if (icon && style.icon) {
      assert.deepEqual(icon.args.slice(2), [HUD_SPRITES[style.icon].w * scale, HUD_SPRITES[style.icon].h * scale]);
    }
    const glyph = draw.find(({ key }) => key === 'battle-digits');
    assert.equal(glyph?.args[1], style.row * 2 * HUD_DIGITS.tileH * HUD_DIGITS.resolution);
    assert.deepEqual(glyph?.args.slice(6), [HUD_DIGITS.tileW * scale, HUD_DIGITS.tileH * scale]);
  }
  draw.length = 0;
  drawDamageNumber(ctx, art, shot(95, true), 1.8);
  assert.equal(draw.length, 0);
});

test('critical hit digits and icon sit close above the bar with their visible pixels clear', () => {
  const { draw, art, ctx } = recorder();
  const barTop = 640;
  drawDamageNumber(ctx, art, shot(95, true), 1, { x: 320, y: barTop });
  const icon = draw.find(({ key }) => key === 'critical-icon-2');
  assert.ok(icon);
  const [ , y, , h] = icon.args;
  assert.ok(barTop - (y + h) >= 2 - 1e-9);
  assert.ok(barTop - (y + h) < 14);
  const glyphs = draw.filter(({ key }) => key === 'battle-digits');
  assert.equal(glyphs.length, 4);
  const { capHeight } = HUD_DIGITS.rows[4];
  for (const { args } of glyphs) {
    const scale = args[7] / HUD_DIGITS.tileH;
    const center = args[5] + (HUD_DIGITS.baseline - capHeight / 2) * scale;
    assert.ok(center + (capHeight / 2 + 3) * scale <= barTop - 2 + 1e-9);
  }
});

test('higher values draw larger even within the same digit tier, slightly right of the bar center', () => {
  const { draw, art, ctx } = recorder();
  const anchor = { x: 400, y: 600 };
  const sizes: number[] = [];
  for (const damage of [1, 9, 11, 85, 110, 900, 1100]) {
    draw.length = 0;
    drawDamageNumber(ctx, art, { ...shot(damage), direction: { dirX: 1, dirY: 0 } }, 1.15, anchor);
    const glyph = draw.find(({ key }) => key === 'battle-digits')!;
    const { tileW, padX, rows } = HUD_DIGITS;
    const scale = glyph.args[6] / tileW;
    const style = damageNumberStyle(damage);
    sizes.push(rows[style.row].size * scale);
    const textWidth = rows[style.row].advance[0] * style.text.length;
    const offset = glyph.args[4] + (padX + textWidth / 2) * scale - anchor.x;
    assert.ok(offset > 0 && offset <= 24);
    const visibleBottom = glyph.args[5] + (HUD_DIGITS.baseline + 3) * scale;
    assert.ok(Math.abs(anchor.y - visibleBottom - 10) < 1e-9);
  }
  assert.ok(sizes.every((size, i) => !i || size > sizes[i - 1]));
});

test('damage glyphs and critical icons stay inside the viewport on all four edges in both modes', () => {
  const view = { width: 320, height: 580, dpr: 2 };
  const layout = battleLayout(view);
  for (const state of [new BattleState(BATTLE_FORMATION), new ChallengeState(() => .5)]) {
    state.action('start');
    for (const [x, y] of [[-80, -90], [810, -90], [-80, 1750], [810, 1750]]) {
      state.combat.impacts.push({ ...shot(1100, true), at: state.debrisTime, x, y });
    }
    state.combat.impacts.push({ ...shot(25), at: state.debrisTime, kind: 'shell' });
    const { draw, art, ctx } = recorder();
    const shift = drawField(ctx, art, state, layout, view);
    const numbers = draw.filter(({ key }) => key === 'battle-digits' || key.startsWith('critical-icon'));
    assert.equal(numbers.length, 40);
    for (const { args } of numbers) {
      const [x, y, w, h] = args.slice(-4);
      const topLeft = layout.toScreen(x, y), bottomRight = layout.toScreen(x + w, y + h);
      assert.ok(topLeft.x + shift.x >= 0 && topLeft.y + shift.y >= 0);
      assert.ok(bottomRight.x + shift.x <= view.width && bottomRight.y + shift.y <= view.height);
    }
  }
});

test('hits show only the latest real damage as a white segment', () => {
  const { draw, art, ctx } = recorder();
  const sim = new CombatSimulation({ carts: BATTLE_FORMATION.carts, soldiers: [{ id: 'unit', troop: 'guard', team: 'enemy', x: 200, y: 800, maxHp: 100 }] });
  const [unit] = sim.soldiers;
  const hit = (time: number, style: 'guard' | 'jade') => applyDamage([
    { target: unit, amount: 20, team: 'ally', kind: 'melee', style },
  ], sim.impacts, sim.deaths, sim.shellMisses, time, () => .5);
  hit(1, 'guard');
  assert.equal(unit.hp, 80);
  assert.ok(!sim.impacts[0].critical);
  drawTroopHealth(ctx, art, unit, 200, 740, 1);
  assert.deepEqual(draw.map(({ key }) => key), ['troop-hp-base', 'troop-hp-enemy', 'troop-hp-loss']);
  assert.deepEqual(draw[0].args.slice(4), [177, 740, 46, 12]);
  assert.ok(Math.abs(draw[2].args[4] - (179 + 42 * .8)) < 1e-8);
  assert.ok(Math.abs(draw[2].args[6] - 42 * .2) < 1e-8);
  const next = 1 + HP_LOSS_HOLD + HP_LOSS_DRAIN / 2;
  assert.ok(Math.abs(trailingTroopHp(unit, next) - 90) < 1e-9);
  hit(next, 'jade');
  assert.equal(unit.hp, 60);
  assert.equal(sim.impacts[1].damage, 20);
  assert.equal(sim.impacts[1].critical, true);
  assert.equal(trailingTroopHp(unit, next), 80);
  draw.length = 0;
  drawTroopHealth(ctx, art, unit, 200, 740, next);
  assert.ok(Math.abs(draw[2].args[6] - 42 * .2) < 1e-8);
  draw.length = 0;
  drawTroopHealth(ctx, art, unit, 200, 740, next + 1);
  assert.deepEqual(draw.map(({ key }) => key), ['troop-hp-base', 'troop-hp-enemy']);
});

test('only elite enemies use the independent 92-unit health bar for both live HP and trailing loss', () => {
  const { draw, art, ctx } = recorder();
  const sim = new CombatSimulation({ carts: BATTLE_FORMATION.carts, soldiers: [
    { id: 'elite-enemy', troop: 'guard', team: 'enemy', elite: true, x: 200, y: 800, maxHp: 1200 },
    { id: 'elite-ally', troop: 'guard', team: 'ally', elite: true, x: 200, y: 800, maxHp: 1200 },
  ] });
  const enemy = sim.soldiers.find(({ id }) => id === 'elite-enemy')!;
  const ally = sim.soldiers.find(({ id }) => id === 'elite-ally')!;
  applyDamage([{ target: enemy, amount: 600, team: 'ally', kind: 'melee' }],
    sim.impacts, sim.deaths, sim.shellMisses, 1, () => .5);
  drawTroopHealth(ctx, art, enemy, 200, 740, 1);
  drawTroopHealth(ctx, art, ally, 200, 740, 1);
  assert.deepEqual(draw.map(({ key, args }) => [key, args.slice(4)]), [
    ['troop-hp-base', [154, 740, 92, 12]],
    ['troop-hp-enemy', [156, 742, 44, 8]],
    ['troop-hp-loss', [200, 742, 44, 8]],
    ['troop-hp-base', [177, 740, 46, 12]],
    ['troop-hp-ally', [179, 742, 42, 8]],
  ]);
});

test('the running pause button uses PSD geometry and keeps a larger touch area', () => {
  const view = { width: 360, height: 800, dpr: 2, capsule: { x: 258, y: 24, w: 94, h: 32 } };
  const layout = battleLayout(view);
  assert.deepEqual(layout.pauseFace, { x: 16, y: 82, w: 28, h: 28 });
  const [pause] = layout.controls('running');
  assert.equal(pause.action, 'pause');
  assert.deepEqual(pause.rect, { x: 6, y: 72, w: 48, h: 48 });
  assert.ok(contains(pause.rect, { x: 30, y: 96 }));
  const state = new BattleState(BATTLE_FORMATION);
  const { draw, art, ctx } = recorder();
  state.action('start');
  drawHud(ctx, art, layout, view, state, layout.controls(state.phase));
  assert.deepEqual(draw.filter(item => item.key === 'pause-button'), [{ key: 'pause-button', args: [16, 82, 28, 28] }]);
  state.action('pause');
  draw.length = 0;
  drawHud(ctx, art, layout, view, state, layout.controls(state.phase));
  assert.ok(!draw.some(item => item.key === 'pause-button'));
});

test('versus countdown sits below pause, freezes, settles at three minutes and resets on retry', () => {
  const view = { width: 360, height: 800, dpr: 2 };
  const layout = battleLayout(view);
  const { labels, art, ctx } = recorder();
  const { carts } = BATTLE_FORMATION;
  const state = new BattleState({ ...BATTLE_FORMATION, soldiers: [], carts: {
    ally: { ...carts.ally, cannon: undefined }, enemy: { ...carts.enemy, cannon: undefined },
  } });
  const render = () => {
    labels.length = 0;
    drawHud(ctx, art, layout, view, state, layout.controls(state.phase));
    return labels.find(label => /^\d{2}:\d{2}$/.test(label.value));
  };
  assert.equal(render(), undefined);
  state.action('start');
  assert.equal(state.combat.timeLimit, 180);
  // Keep both carts standing so this match must reach the deadline.
  for (const commander of Object.values(state.combat.commanders!)) {
    commander.nextWaveAt = Infinity;
    commander.nextSkillAt = Infinity;
    commander.lord!.nextHealAt = Infinity; // This test isolates time-limit settlement from healing.
  }
  state.combat.carts.enemy.hp = 99;
  assert.deepEqual(render(), { value: '03:00', x: 30, y: 123 });
  for (let i = 0; i < 4; i++) state.advance(.25);
  assert.equal(render()?.value, '02:59');
  state.action('pause');
  state.advance(10);
  assert.equal(state.elapsed, 1);
  assert.equal(render()?.value, '02:59');
  state.action('resume');
  for (let i = 0; i < 715; i++) state.advance(.25);
  for (let i = 0; i < 14; i++) state.advance(COMBAT_STEP);
  assert.equal(state.phase, 'running');
  assert.equal(render()?.value, '00:01');
  state.advance(COMBAT_STEP);
  assert.equal(state.elapsed, 180);
  assert.equal(state.phase, 'won');
  assert.equal(render(), undefined);
  assert.ok(labels.some(label => label.value.startsWith('时间到')));
  state.action('retry');
  assert.equal(render()?.value, '03:00');
});

test('recruit waves keep spawning without a command badge beside either cart', () => {
  const state = new BattleState(BATTLE_FORMATION, () => () => .5);
  state.action('start');
  const { ally, enemy } = state.combat.commanders!;
  for (let i = 0; i < 40 && (!ally.wave || !enemy.wave); i++) state.advance(.25);
  for (const commander of [ally, enemy]) {
    assert.ok(commander.wave && commander.wave.count > 0);
    assert.ok(state.elapsed - commander.wave.at < 1.9);
  }
  const view = { width: 420, height: 900, dpr: 1 };
  const layout = battleLayout(view);
  const { labels, ctx, art } = recorder();
  drawHud(ctx, art, layout, view, state, layout.controls(state.phase));
  assert.ok(labels.some(({ value }) => /^\d{2}:\d{2}$/.test(value)));
  assert.ok(!labels.some(({ value }) => value.startsWith(LORD_SKILL_NAMES.recruit)));
});

test('versus nicknames sit above the cart bars and the bot keeps one nickname per match', () => {
  const view = { width: 360, height: 800, dpr: 2 };
  const layout = battleLayout(view);
  const state = new BattleState(BATTLE_FORMATION, () => () => .5);
  const { art, ctx } = recorder();
  const names = () => [state.enemyNickname, '主公'];
  const drawn: unknown[] = [];
  ctx.strokeText = (label, x, y) => { if (names().includes(label)) drawn.push(['stroke', label, x, y, ctx.strokeStyle, ctx.font, ctx.textAlign]); };
  ctx.fillText = (label, x, y) => { if (names().includes(label)) drawn.push(['fill', label, x, y, ctx.fillStyle]); };
  const check = () => {
    drawn.length = 0;
    drawHud(ctx, art, layout, view, state, layout.controls(state.phase));
    assert.deepEqual(drawn, [layout.enemy, layout.ally].flatMap((bar, index) => {
      const label = names()[index], x = bar.x + bar.w / 2, y = bar.y - 24 * layout.scale;
      return [['stroke', label, x, y, '#000', 'bold 12px sans-serif', 'center'], ['fill', label, x, y, '#fff']];
    }));
  };
  const initial = state.enemyNickname;
  assert.match(initial, /^\p{Script=Han}{3,6}$/u);
  check();
  state.action('start');
  check();
  state.action('pause');
  check();
  state.action('resume');
  assert.equal(state.enemyNickname, initial);
  state.combat.carts.enemy.hp = 0;
  for (let i = 0; i < 4; i++) state.advance(.25);
  assert.equal(state.phase, 'won');
  assert.equal(state.enemyNickname, initial);
  state.action('retry');
  assert.notEqual(state.enemyNickname, initial);
  check();
  const retry = state.enemyNickname;
  state.action('pause');
  state.action('reset');
  assert.notEqual(state.enemyNickname, retry);
  assert.equal(state.phase, 'ready');
  check();
});

test('active heroes have a small black-outlined white name just below their feet in both modes', () => {
  const view = { width: 360, height: 800, dpr: 2 };
  const layout = battleLayout(view);
  const { art, ctx } = recorder();
  const names = new Set<string>(Object.values(HERO_NAMES));
  const labels: unknown[][] = [];
  ctx.strokeText = (name, x, y) => { if (names.has(name)) labels.push([name, x, y, ctx.strokeStyle, ctx.font, ctx.textAlign, ctx.lineWidth]); };
  ctx.fillText = (name, x, y) => { if (names.has(name)) labels.push([name, x, y, ctx.fillStyle]); };
  for (const state of [new BattleState(BATTLE_FORMATION), new ChallengeState(() => .3, true)]) {
    state.action('start');
    if (state instanceof ChallengeState) {
      assert.equal(state.action('refresh-heroes'), true);
      assert.equal(state.action('hero-card-1'), true);
    }
    for (let i = 0; i < 3; i++) state.advance(.25);
    const heroes = state.combat.soldiers.filter(unit => unit.hero && unit.hp > 0).sort((a, b) => a.y - b.y);
    assert.equal(heroes.length, state instanceof BattleState ? 2 : 1);
    for (const unit of heroes) { unit.mode = 'idle'; unit.strikeUntil = 0; }
    labels.length = 0;
    drawField(ctx, art, state, layout, view);
    const expected = (units: typeof heroes) => units.flatMap(unit => {
      const name = HERO_NAMES[unit.hero!];
      return [[name, unit.x, unit.y + 16, '#000', 'bold 16px sans-serif', 'center', 2.5], [name, unit.x, unit.y + 16, '#fff']];
    });
    assert.deepEqual(labels, expected(heroes));
    heroes[0].hp = 0;
    heroes[0].fallAt = state.elapsed;
    labels.length = 0;
    drawField(ctx, art, state, layout, view);
    assert.deepEqual(labels, expected(heroes.slice(1)));
  }
});


test('hero team marker uses distinct shapes and colours without changing names', async () => {
  const { drawHeroTeamMarker } = await import('../src/battle/field.ts');
  const shapes: string[] = [], colours: unknown[] = [];
  const ctx = new Proxy({
    arc() { shapes.push('circle'); }, moveTo() { shapes.push('diamond'); },
    fill() { colours.push(this.fillStyle); }, fillStyle: '',
  }, { get: (target, key) => Reflect.get(target, key) ?? (() => {}) }) as unknown as CanvasRenderingContext2D;
  drawHeroTeamMarker(ctx, 'ally', 10, 10);
  drawHeroTeamMarker(ctx, 'enemy', 10, 10);
  assert.deepEqual(shapes, ['circle', 'diamond']);
  assert.deepEqual(colours, ['#8ee8ff', '#ff9575']);
});

test('heroes and carts show only the actual latest hit, including lethal damage', () => {
  const sim = new CombatSimulation({ carts: BATTLE_FORMATION.carts, soldiers: [
    { id: 'hero', troop: 'guard', team: 'ally', hero: 'hero-guan-yu', x: 200, y: 800, maxHp: 100 },
  ] });
  const hero = sim.soldiers[0], cart = sim.carts.enemy;
  const hit = (target: typeof hero | typeof cart, amount: number, time: number) => applyDamage([
    { target, amount, team: target.team === 'ally' ? 'enemy' : 'ally', kind: 'melee' },
  ], sim.impacts, sim.deaths, sim.shellMisses, time, () => .5);
  hero.hp = 100; hero.maxHp = 100; hit(hero, 20, 1); hit(hero, 500, 1.1);
  assert.equal(hero.hp, 0); assert.equal(trailingTroopHp(hero, 1.1), 80);
  const { draw, art, ctx } = recorder();
  drawGeneralHealth(ctx, art, 'ally', 200, 100, hero.hp, hero.maxHp, trailingTroopHp(hero, 1.1));
  let loss = draw.find(x => x.key === 'troop-hp-loss')!;
  assert.ok(Math.abs(loss.args[6] - 66 * .8) < 1e-8);
  draw.length = 0;
  cart.hp = 100; cart.maxHp = 100; hit(cart, 25, 1);
  drawCartHealth(ctx, art, 'enemy', { x: 0, y: 0, w: 214, h: 18 }, cart.hp, cart.maxHp, 'enemy', trailingTroopHp(cart, 1));
  loss = draw.find(x => x.key === 'troop-hp-loss')!;
  assert.ok(Math.abs(loss.args[6] - 210 * .25) < 1e-8);
  hit(cart, 500, 1.1);
  assert.equal(cart.hp, 0); assert.equal(trailingTroopHp(cart, 1.1), 75);
  assert.equal(trailingTroopHp(cart, 1.1 + HP_LOSS_HOLD + HP_LOSS_DRAIN + .01), 0);
});

test('field retains fatal white bars for a hero and a recruit after the hit', () => {
  const state = new BattleState(BATTLE_FORMATION); state.action('start');
  state.combat = new CombatSimulation({ carts: BATTLE_FORMATION.carts, soldiers: [
    { id: 'hero', troop: 'guard', team: 'ally', hero: 'hero-guan-yu', x: 220, y: 800, maxHp: 100 },
    { id: 'troop', troop: 'guard', team: 'enemy', x: 450, y: 800, maxHp: 100 },
  ] });
  const [hero, troop] = state.combat.soldiers;
  applyDamage([hero, troop].map(target => ({ target, amount: 10000, team: target.team === 'ally' ? 'enemy' as const : 'ally' as const, kind: 'melee' as const })),
    state.combat.impacts, state.combat.deaths, state.combat.shellMisses, state.debrisTime, () => .5);
  const { draw, art, ctx } = recorder(), view = { width: 360, height: 800, dpr: 1 };
  drawField(ctx, art, state, battleLayout(view), view);
  assert.equal(draw.filter(x => x.key === 'troop-hp-loss').length, 2);
  state.combat.result = 'won'; state.phase = 'won'; state.advance(.4); draw.length = 0;
  drawField(ctx, art, state, battleLayout(view), view);
  assert.equal(draw.filter(x => x.key === 'troop-hp-loss').length, 2, 'death bars survive hidden bodies and battle settlement');
  state.advance(.2); draw.length = 0; drawField(ctx, art, state, battleLayout(view), view);
  assert.equal(draw.filter(x => x.key === 'troop-hp-loss').length, 0);
});
