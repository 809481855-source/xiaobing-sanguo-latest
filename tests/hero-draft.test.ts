import assert from 'node:assert/strict';
import test from 'node:test';
import { STANDARD_HERO_NAMES, LORD_PORTRAITS, LORDS } from '../src/battle/catalog.ts';
import { createBattleFormation } from '../src/battle/combat/formation.ts';
import { drawGenerals, HERO_TROOPS } from '../src/battle/combat/heroes.ts';
import { drawField } from '../src/battle/field.ts';
import { battleLayout } from '../src/battle/layout.ts';
import { BattleState } from '../src/battle/state.ts';
import { BATTLE_IMAGES } from '../src/resources.ts';

test('every hero is eligible and each opening draft draws five different generals', () => {
  const heroes = Object.keys(STANDARD_HERO_NAMES);
  const eligible = new Set();
  for (let index = 0; index < heroes.length; index++) {
    const roster = drawGenerals(5, () => (index + .5) / heroes.length);
    assert.equal(roster.length, 5);
    assert.equal(new Set(roster.map(unit => unit.hero)).size, 5);
    assert.ok(roster.every(unit => unit.troop === HERO_TROOPS[unit.hero]));
    eligible.add(roster[0].hero);
  }
  assert.deepEqual([...eligible].sort(), heroes.sort());
  assert.ok(!eligible.has(LORDS.ally.sprite));
});

test('a new session draws a new player lineup without changing the enemy roster', () => {
  const first = new BattleState(undefined, () => () => 0);
  const second = new BattleState(undefined, () => () => .999);
  assert.notDeepEqual(first.alliedGenerals.map(unit => unit.hero), second.alliedGenerals.map(unit => unit.hero));
  const enemies = (random: () => number) => createBattleFormation(random).soldiers.filter(unit => unit.team === 'enemy');
  assert.deepEqual(enemies(() => 0), enemies(() => .999));
});

test('Liu Bei and Cao Cao can deploy alongside the independent player avatar', () => {
  const state = new BattleState(undefined, () => () => 0);
  assert.deepEqual(state.alliedGenerals.slice(0, 2).map(unit => unit.hero), ['hero-liu-bei', 'hero-cao-cao']);
  const playerSprite = LORDS.ally.sprite;
  const files = new Map(BATTLE_IMAGES);
  assert.equal(files.get(playerSprite), 'assets/battle/characters/lord/lord-player.png');
  assert.equal(files.get(LORDS.ally.shadow), 'assets/battle/characters/lord/lord-player-shadow.png');
  assert.equal(files.get('hero-liu-bei'), 'assets/battle/hero-portraits-current/hero-liu-bei.png');
  state.action('start');
  assert.equal(state.combat.soldiers.length, 0);
  for (let i = 0; i < 3; i++) state.advance(.25);
  assert.deepEqual(state.combat.soldiers.filter(unit => unit.team === 'ally' && unit.hero).map(unit => unit.hero), ['hero-liu-bei']);
  for (let i = 0; i < 8; i++) state.advance(.25);
  assert.deepEqual(state.combat.soldiers.filter(unit => unit.team === 'ally' && unit.hero).map(unit => unit.hero), ['hero-liu-bei', 'hero-cao-cao']);
  assert.ok(!new Set<string | undefined>(state.combat.soldiers.map(unit => unit.hero)).has(playerSprite));

  const drawn: string[] = [];
  const ctx = new Proxy({
    drawImage: (image: { key: string }) => drawn.push(image.key),
    createLinearGradient: () => ({ addColorStop() {} }),
  }, { get: (target, key) => key in target ? Reflect.get(target, key) : () => {} }) as unknown as CanvasRenderingContext2D;
  const art = Object.fromEntries([...Object.keys(LORD_PORTRAITS), 'hero-liu-bei', 'hero-cao-cao'].map(key => [key, { key }])) as unknown as Parameters<typeof drawField>[1];
  const view = { width: 390, height: 844, dpr: 1 };
  drawField(ctx, art, state, battleLayout(view), view);
  assert.equal(drawn.filter(key => key in LORD_PORTRAITS).length, 2);
  assert.equal(drawn.filter(key => key === playerSprite).length, 1, 'only the upper opponent shows the front');
  assert.equal(drawn.filter(key => key === 'hero-liu-bei').length, 1);
  assert.equal(drawn.filter(key => key === 'hero-cao-cao').length, 1);
});
