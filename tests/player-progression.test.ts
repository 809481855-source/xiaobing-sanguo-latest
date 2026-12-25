import assert from 'node:assert/strict';
import test from 'node:test';
import { applyDamage } from '../src/battle/combat/damage.ts';
import { createBattleFormation } from '../src/battle/combat/formation.ts';
import { COMBAT_STEP } from '../src/battle/combat/config.ts';
import { HERO_CARD_ACTIONS, HERO_QUALITY, HERO_REFRESH_COST, LORD_UPGRADE_COST, SLOT_UNLOCK_ORDER, STARTING_GOLD } from '../src/battle/combat/player-progression.ts';
import { battleLayout } from '../src/battle/layout.ts';
import { CARD_FALLBACK_SIDE_ALLOWANCE, CARD_PORTRAIT_SCALE, drawProgressionHud, progressionLayout } from '../src/battle/progression-hud.ts';
import { BattleState } from '../src/battle/state.ts';
import { ChallengeState } from '../src/challenge/state.ts';
import { challengeLayout } from '../src/challenge/hud.ts';
import { HUD_SPRITES, SPRITES } from '../src/battle/catalog.ts';
import type { HeroSprite } from '../src/battle/catalog.ts';
import { HERO_FEET } from '../src/battle/hero-sprite.ts';
import { heroAttackAtlases, HERO_ATTACK_CELL, HERO_ATTACK_DIRECTIONS, HERO_SOURCE_BODY, heroSourceEyeHeight } from '../src/battle/hero-attack-atlas.ts';
import type { Art } from '../src/battle/art.ts';

const versus = () => new BattleState(createBattleFormation(() => .3, null, true), () => () => .3);
const challenge = () => new ChallengeState(() => .3, true);
const initialHeroes = (state: BattleState | ChallengeState) => state.combat.soldiers.filter(unit => unit.team === 'ally' && unit.hero);
function openMatch(state: BattleState | ChallengeState) {
  state.action('start');
  const p = state.combat.progression!;
  assert.equal(p.coins, STARTING_GOLD);
  assert.equal(p.lordLevel, 1);
  assert.equal(p.emptySlot?.id, 'ally-general-3');
  assert.deepEqual(p.cards, []);
  assert.deepEqual(initialHeroes(state), []);
  return p;
}

function start(state: BattleState | ChallengeState) {
  const p = openMatch(state);
  assert.equal(state.action('refresh-heroes'), true);
  assert.equal(state.action('hero-card-1'), true);
  for (let n = 0; n < 3; n++) state.advance(.25);
  assert.deepEqual(initialHeroes(state).map(unit => unit.id), ['ally-general-3']);
  return p;
}

test('both modes start with 30 gold and a vacant slot; only choosing a refreshed card summons the first hero', () => {
  for (const make of [versus, challenge]) {
    const state = make();
    const p = openMatch(state);
    assert.notEqual(state.action('hero-card-1'), true);
    state.advance(.25);
    assert.deepEqual(initialHeroes(state), []);
    assert.equal(state.action('refresh-heroes'), true);
    assert.equal(p.coins, 0);
    assert.equal(p.cards.length, 3);
    assert.ok(p.cards.every(card => card.kind === 'recruit' && card.slotId === 'ally-general-3'));
    assert.equal(new Set(p.cards.map(card => card.hero)).size, 3);
    assert.deepEqual(initialHeroes(state), []);
    const selected = p.cards[1];
    assert.equal(state.action('hero-card-2'), true);
    assert.deepEqual(initialHeroes(state).map(unit => [unit.id, unit.hero, unit.heroSummonedAt]),
      [['ally-general-3', selected.hero, state.elapsed]]);
    assert.equal(p.coins, 0);
    assert.equal(p.cards.length, 0);
  }
});

test('both modes can save gold and open fixed slots before recruiting any hero', () => {
  for (const make of [versus, challenge]) {
    const state = make();
    const p = openMatch(state);
    assert.notEqual(state.action('upgrade-lord'), true);
    // Use income from the normal battle, with no card purchase or hero on the field.
    while (state.phase === 'running' && p.coins < LORD_UPGRADE_COST && state.elapsed < 120) state.advance(.25);
    assert.ok(p.coins >= LORD_UPGRADE_COST);
    assert.deepEqual(initialHeroes(state), []);
    assert.deepEqual(p.cards, []);
    const earnedCoins = p.coins;
    assert.equal(state.action('upgrade-lord'), true);
    assert.equal(p.coins, earnedCoins - LORD_UPGRADE_COST);
    assert.equal(p.emptySlot?.id, 'ally-general-3');
    assert.ok(p.isSlotOpen(2));
    assert.deepEqual(initialHeroes(state), []);
    p.coins = LORD_UPGRADE_COST * 4;
    for (let level = 3; level <= 5; level++) {
      assert.equal(state.action('upgrade-lord'), true);
      assert.deepEqual([1, 2, 3, 4, 5].filter(n => p.isSlotOpen(n)), SLOT_UNLOCK_ORDER.slice(0, level).sort());
      assert.equal(p.coins, LORD_UPGRADE_COST * (6 - level));
    }
    assert.equal(state.action('upgrade-lord') === true, false);
    assert.equal(p.coins, 50);
    assert.equal(initialHeroes(state).length, 0, 'unlocking alone does not fill a slot');
  }
});

test('30 coin offers keep time running, give both legal choices, and only award one card', () => {
  for (const make of [versus, challenge]) {
    const state = make();
    const p = start(state);
    p.coins = 29;
    assert.equal(state.action('refresh-heroes') === true, false);
    assert.equal(p.coins, 29);
    p.coins = HERO_REFRESH_COST + LORD_UPGRADE_COST + 3;
    state.action('upgrade-lord');
    assert.equal(state.action('refresh-heroes'), true);
    assert.equal(p.coins, 3);
    assert.ok(p.cards.some(card => card.kind === 'recruit'));
    assert.ok(p.cards.some(card => card.kind === 'upgrade'));
    assert.ok(p.cards.every(card => HERO_QUALITY[card.hero]));
    const shown = p.cards;
    state.action('refresh-heroes');
    assert.equal(p.cards, shown);
    const elapsed = state.elapsed;
    state.advance(.2);
    assert.equal(state.phase, 'running');
    assert.ok(state.elapsed > elapsed);
    assert.equal(p.cards, shown);
    state.action(HERO_CARD_ACTIONS[p.cards.findIndex(card => card.kind === 'recruit')]);
    assert.deepEqual(initialHeroes(state).map(unit => unit.id), ['ally-general-3', 'ally-general-2']);
    assert.equal(new Set(initialHeroes(state).map(unit => unit.hero)).size, 2);
    state.action('hero-card-1');
    assert.equal(initialHeroes(state).length, 2);
    assert.equal(p.coins, 3);
  }
});

test('five filled slots only offer upgrades; level five improves damage and defense and ends refresh', () => {
  const state = versus();
  const p = start(state);
  const [hero] = initialHeroes(state);
  const damage = hero.stats.damage;
  const maxHp = hero.maxHp;
  p.coins = 2000;
  for (let i = 0; i < 4; i++) {
    state.action('upgrade-lord');
    state.action('refresh-heroes');
    state.action(HERO_CARD_ACTIONS[p.cards.findIndex(card => card.kind === 'recruit')]);
  }
  assert.equal(initialHeroes(state).length, 5);
  assert.equal(new Set(initialHeroes(state).map(unit => unit.hero)).size, 5);
  while (p.canRefresh) {
    assert.equal(state.action('refresh-heroes'), true);
    assert.ok(p.cards.every(card => card.kind === 'upgrade'));
    state.action('hero-card-1');
  }
  assert.ok(initialHeroes(state).every(unit => unit.heroLevel === 5));
  assert.ok(hero.stats.damage > damage && hero.maxHp > maxHp);
  const beforeHit = hero.hp;
  applyDamage([{ target: hero, amount: 25, kind: 'melee', team: 'enemy' }], [], [], [], state.elapsed, () => .5);
  assert.equal(beforeHit - hero.hp, 17);
  const balance = p.coins;
  assert.equal(state.action('refresh-heroes') === true, false);
  assert.equal(p.coins, balance);
  state.action('pause');
  state.action('reset');
  assert.notEqual(state.combat.progression, p);
  assert.equal(state.combat.progression?.lordLevel, 1);
  assert.equal(state.combat.progression?.coins, STARTING_GOLD);
  assert.equal(state.combat.progression?.cards.length, 0);
});

test('both sides get 1–4 coins for actual kills, each credited once to the killing side', () => {
  const setup = createBattleFormation(() => .3, null, true);
  setup.deploymentTime = 0;
  setup.soldiers = [...setup.soldiers,
    { id: 'test-enemy', team: 'enemy', troop: 'guard', x: 300, y: 760, maxHp: 5 },
    { id: 'test-ally', team: 'ally', troop: 'guard', x: 500, y: 800, maxHp: 5 },
  ];
  const state = new BattleState(setup);
  state.action('start');
  for (const [team, id] of [['enemy', 'test-enemy'], ['ally', 'test-ally']] as const) {
    const unit = state.combat.soldiers.find(item => item.id === id)!;
    state.combat.projectiles.push({ kind: 'shell', team: team === 'ally' ? 'enemy' : 'ally', targetId: id,
      x: unit.x, y: unit.y - 37, dirX: 0, dirY: 1, damage: 20, speed: 1e6 });
  }
  state.advance(COMBAT_STEP);
  const [enemy, ally] = ['test-enemy', 'test-ally'].map(id => state.combat.deaths.find(death => death.id === id)!);
  assert.ok(enemy.coins! >= 1 && enemy.coins! <= 4);
  assert.ok(ally.coins! >= 1 && ally.coins! <= 4);
  assert.equal(enemy.killer, 'ally');
  assert.equal(ally.killer, 'enemy');
  assert.equal(state.combat.progressions.enemy?.coins, STARTING_GOLD + ally.coins!);
  assert.equal(state.combat.progression?.coins, STARTING_GOLD + enemy.coins!);
  state.advance(.25);
  assert.equal(state.combat.progressions.enemy?.coins, STARTING_GOLD + ally.coins!);
  assert.equal(state.combat.progression?.coins, STARTING_GOLD + enemy.coins!);
});

test('management controls stay to either side of the cart, and cards exclusively receive input', () => {
  const state = challenge();
  const p = start(state);
  p.coins = 100;
  state.action('upgrade-lord');
  for (const view of [{ width: 280, height: 510, dpr: 1 }, { width: 400, height: 900, dpr: 2, insets: { left: 4, right: 4, top: 26, bottom: 26 } }]) {
    const field = battleLayout(view);
    const { buttons: [left, right] } = progressionLayout(view, field, state.phase, p)!;
    assert.ok(left.rect.x + left.rect.w < field.ally.x);
    assert.ok(right.rect.x > field.ally.x + field.ally.w);
  }
  state.action('refresh-heroes');
  const view = { width: 390, height: 844, dpr: 1 };
  const active = progressionLayout(view, battleLayout(view), state.phase, p)!;
  assert.ok(active.controls.every(control => control.action.startsWith('hero-card-')));
  state.combat.carts.ally.hp = 0;
  state.advance(.25);
  assert.equal(state.phase, 'lost');
  assert.equal(p.cards.length, 0);
});

test('the native canvas keeps the PSD positions for buttons, wave UI and three cards', () => {
  const state = challenge();
  const p = start(state);
  p.coins = 100;
  state.action('upgrade-lord');
  state.action('refresh-heroes');
  const view = { width: 720, height: 1600, dpr: 1 };
  const field = battleLayout(view);
  const layout = progressionLayout(view, field, state.phase, p)!;
  const { header, bar, marker, pauseFace, controls } = challengeLayout(view, state, field);
  assert.deepEqual(layout.faces, [{ x: 20, y: 1448, w: 174, h: 98 }, { x: 526, y: 1448, w: 174, h: 98 }]);
  assert.deepEqual(layout.offerControls.map(c => c.rect), [93, 282, 471].map(x => ({ x, y: 721, w: 158, h: 214 })));
  assert.deepEqual(layout.promptRect, { x: 286, y: 999, w: 147, h: 29 });
  assert.deepEqual(header, { x: 219, y: 34, w: 282, h: 50 });
  assert.deepEqual(bar, { x: 34, y: 101, w: 652, h: 16 });
  assert.deepEqual(marker, { x: 21, y: 87, w: 30, h: 40 });
  assert.equal(pauseFace.y, field.pauseFace.y - 132);
  const pause = controls.find(control => control.action === 'pause')!.rect;
  assert.ok(pause.x <= pauseFace.x + pauseFace.w / 2 && pause.x + pause.w >= pauseFace.x + pauseFace.w / 2);
  assert.ok(pause.y <= pauseFace.y + pauseFace.h / 2 && pause.y + pause.h >= pauseFace.y + pauseFace.h / 2);
});

test('the first offer shows all portraits without waiting for any attack atlas', () => {
  const state = challenge();
  const p = openMatch(state);
  assert.equal(state.action('refresh-heroes'), true);
  const art = Object.fromEntries(p.cards.map(card => [card.hero, { id: card.hero }])) as unknown as Art;
  const drawn: string[] = [];
  const ctx = new Proxy({ drawImage(image: { id: string }) { drawn.push(image.id); } },
    { get: (obj, key) => Reflect.get(obj, key) ?? (() => {}) }) as unknown as CanvasRenderingContext2D;
  const view = { width: 390, height: 844, dpr: 1 };
  drawProgressionHud(ctx, art, view, p, progressionLayout(view, battleLayout(view), 'running', p)!);
  assert.deepEqual(drawn, p.cards.map(card => card.hero));
});

test('card UI draws original quality art, exactly one recommendation, and the PSD arrow for upgrades', () => {
  const p = start(challenge());
  const view = { width: 390, height: 844, dpr: 2 };
  const field = battleLayout(view);
  const art = { hud: Object.fromEntries(Object.keys(HUD_SPRITES).map(key => [key, { key }])) } as unknown as Art;
  const draws: string[] = [], labels: string[] = [];
  const ctx = new Proxy({}, { get: (_, key) => {
    if (key === 'drawImage') return (image: { key: string }) => draws.push(image.key);
    if (key === 'fillText') return (label: string) => labels.push(label);
    return () => {};
  } }) as CanvasRenderingContext2D;
  p.cards = [
    { kind: 'recruit', hero: 'hero-zhang-fei', level: 1, slotId: 'ally-general-2' },
    { kind: 'upgrade', hero: 'hero-liu-bei', level: 2, slotId: 'ally-general-3' },
    { kind: 'recruit', hero: 'hero-lu-bu', level: 1, slotId: 'ally-general-2' },
  ];
  let layout = progressionLayout(view, field, 'running', p)!;
  assert.deepEqual(layout.offerControls.map(c => c.label.startsWith('推荐：')), [false, false, true]);
  drawProgressionHud(ctx, art, view, p, layout);
  assert.deepEqual(draws, ['upgrade-lord-button', 'refresh-heroes-button',
    'progression-card-shade', 'progression-card-green', 'progression-card-blue', 'progression-card-upgrade',
    'progression-card-orange', 'progression-card-recommended', 'progression-card-prompt']);
  assert.ok(labels.includes('升级至 2 级'));
  p.cards = [{ kind: 'upgrade', hero: 'hero-guan-yu', level: 4, slotId: 'ally-general-3' }];
  layout = progressionLayout(view, field, 'running', p)!;
  draws.length = 0;
  drawProgressionHud(ctx, art, view, p, layout);
  assert.ok(draws.includes('progression-card-purple'));
  assert.ok(draws.includes('progression-card-recommended') && draws.includes('progression-card-upgrade'));
});

test('unaffordable prices turn red without fading the button, and show current coins over cost', () => {
  const state = challenge();
  const p = start(state);
  const view = { width: 720, height: 1600, dpr: 1 };
  const art = { hud: Object.fromEntries(Object.keys(HUD_SPRITES).map(key => [key, { key }])) } as unknown as Art;
  const labels: [string, string][] = [];
  const alphas: number[] = [];
  const ctx = {
    globalAlpha: 1, fillStyle: '', save() {}, restore() {},
    fillText(value: string) { labels.push([value, this.fillStyle]); },
    drawImage() { alphas.push(this.globalAlpha); },
  } as unknown as CanvasRenderingContext2D;
  for (const coins of [0, 30, 50]) {
    p.coins = coins;
    const layout = progressionLayout(view, battleLayout(view), 'running', p)!;
    drawProgressionHud(ctx, art, view, p, layout);
  }
  assert.deepEqual(labels, [
    ['0/50', '#ff3125'], ['1级', '#215715'], ['0/30', '#ff3125'],
    ['30/50', '#ff3125'], ['1级', '#215715'], ['30/30', '#fff'],
    ['50/50', '#fff'], ['1级', '#215715'], ['50/30', '#fff'],
  ]);
  assert.deepEqual(alphas, [1, 1, 1, 1, 1, 1]);
  p.coins = 200;
  for (const level of [2, 3, 4, 5]) {
    assert.equal(state.action('upgrade-lord'), true);
    const layout = progressionLayout(view, battleLayout(view), state.phase, p)!;
    labels.length = 0;
    drawProgressionHud(ctx, art, view, p, layout);
    assert.equal(layout.buttons[0].disabled, level === 5);
    assert.deepEqual(labels, level === 5 ? [['已满级', '#fff'], ['0/30', '#ff3125']]
      : [[`${p.coins}/50`, '#fff'], [`${level}级`, '#215715'], [`${p.coins}/30`, '#fff']]);
  }
});

test('every refresh card keeps the original mother-sheet body scale and common foot baseline', () => {
  const heroes = Object.keys(heroAttackAtlases) as HeroSprite[];
  const portraits = Object.fromEntries(heroes.map(hero => [hero, { key: `old-portrait:${hero}` }]));
  const art = {
    ...portraits,
    heroAttacks: Object.fromEntries(heroes.map(hero => [hero, { ...heroAttackAtlases[hero], image: { key: hero } }])),
  } as unknown as Art;
  const draws: { key: string; rects: number[] }[] = [];
  const ctx = new Proxy({}, { get: (_, key) => key === 'drawImage'
    ? (image: { key: string }, ...rects: number[]) => draws.push({ key: image.key, rects }) : () => {},
  }) as CanvasRenderingContext2D;
  const view = { width: 720, height: 1600, dpr: 1 };
  const field = battleLayout(view);
  const { w, h, footX, footY } = HERO_ATTACK_CELL;
  const source = [0, HERO_ATTACK_DIRECTIONS.indexOf('south') * h, w, h];
  for (const make of [versus, challenge]) {
    const state = make();
    const p = start(state);
    for (let i = 0; i < heroes.length; i += 3) {
      p.cards = heroes.slice(i, i + 3).map(hero => ({ kind: 'recruit', hero, level: 1, slotId: 'ally-general-2' }));
      const layout = progressionLayout(view, field, state.phase, p)!;
      draws.length = 0;
      drawProgressionHud(ctx, art, view, p, layout);
      assert.deepEqual(draws.map(({ key }) => key), p.cards.map(({ hero }) => hero));
      for (const [{ key, rects }, { rect: r }] of draws.map((draw, idx) => [draw, layout.offerControls[idx]] as const)) {
        assert.deepEqual(rects.slice(0, 4), source);
        const eyes = HERO_SOURCE_BODY[key as HeroSprite]!.attackEyeY;
        const [dx, dy, dw, dh] = rects.slice(4);
        const scale = dh / h;
        const close = (value: number, want: number) => assert.ok(Math.abs(value - want) < 1e-8, `${key}: ${value} ≠ ${want}`);
        close(dx + footX * scale, r.x + r.w / 2);
        close(dw / w, scale);
        close(dy + footY * scale, r.y + 156);
        close((footY - eyes) * scale, heroSourceEyeHeight(key as HeroSprite)! * CARD_PORTRAIT_SCALE);
      }
      draws.length = 0;
      drawProgressionHud(ctx, portraits as unknown as Art, view, p, layout);
      assert.equal(draws.length, p.cards.length);
      for (const [i, { key, rects }] of draws.entries()) {
        const { hero } = p.cards[i];
        const { x, y, w } = layout.offerControls[i].rect;
        const [left, top, destW, destH] = rects;
        const [, sole] = HERO_FEET[hero];
        const marks = HERO_SOURCE_BODY[hero]!;
        const scale = destH / SPRITES[hero].h;
        assert.equal(key, `old-portrait:${hero}`);
        assert.ok(Math.abs(top + sole * scale - (y + 156)) < 1e-8, hero);
        assert.ok(Math.abs((sole - marks.fallbackEyeY) * scale - heroSourceEyeHeight(hero)! * CARD_PORTRAIT_SCALE) < 1e-8, hero);
        assert.ok(left >= x - CARD_FALLBACK_SIDE_ALLOWANCE && left + destW <= x + w + CARD_FALLBACK_SIDE_ALLOWANCE,
          `${hero} wide fallback stays in its card spacing without resizing`);
      }
    }
  }
});
