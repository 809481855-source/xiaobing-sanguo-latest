import assert from 'node:assert/strict';
import test from 'node:test';
import { ALL_HEROES, HeroCollection, MAX_LINEUP_HEROES } from '../src/app/hero-collection.ts';
import type { HeroCollectionSave } from '../src/app/hero-collection.ts';
import { heroesLayout } from '../src/app/heroes-screen.ts';
import { HERO_NAMES } from '../src/battle/catalog.ts';
import type { HeroSprite } from '../src/battle/catalog.ts';
import { STANDARD_HERO_POOL } from '../src/battle/combat/heroes.ts';
import { BattleGame } from '../src/battle/game.ts';
import type { GameOptions } from '../src/battle/game.ts';
import type { Action, Control, ScreenPhase } from '../src/battle/layout.ts';
import type { BattleState } from '../src/battle/state.ts';
import type { ChallengeState } from '../src/challenge/state.ts';
import { PORTAL_ART } from '../src/story/assets.ts';
import { SCIENTIST } from '../src/story/episode.ts';
import type { StoryState } from '../src/story/episode.ts';

const flush = () => new Promise<void>(resolve => setImmediate(resolve));
const image = (path: string) => ({ path, width: 720, height: 1600 }) as unknown as CanvasImageSource;
const defaultLineup = STANDARD_HERO_POOL.slice(0, MAX_LINEUP_HEROES);
const selected: HeroSprite = 'hero-zhou-yu';
const heroAction = (hero: HeroSprite): Action => `lineup:${hero}`;

function fixture(options: Partial<Pick<GameOptions, 'storySave' | 'heroSave' | 'loadImage' | 'storyRandom'>> = {}) {
  const frames: ((t: number) => void)[] = [];
  const labels: string[] = [];
  const pictures: string[] = [];
  let phase: ScreenPhase = 'login', controls: Control[] = [];
  let time = 0;
  const noop = () => {};
  const context = new Proxy({}, { get: (_, key) => {
    if (key === 'drawImage') return (picture: { path: string }) => pictures.push(picture.path);
    if (key === 'fillText') return (label: string) => labels.push(label);
    if (key === 'createLinearGradient' || key === 'createRadialGradient') return () => ({ addColorStop: noop });
    if (key === 'measureText') return () => ({ width: 24 });
    return noop;
  } }) as CanvasRenderingContext2D;
  const game = new BattleGame({ context, surface: { width: 360, height: 800 }, manualBattleStart: true, storyRandom: () => 0,
    loadImage: async path => image(path), requestFrame: callback => frames.push(callback),
    onControls: (next, nextPhase) => { controls = next; phase = nextPhase; }, ...options });
  game.resize({ width: 360, height: 800, dpr: 1 });
  const act = (action: Action) => {
    const control = controls.find(item => item.action === action);
    assert.ok(control, `missing ${action} on ${phase}`);
    game.press(control.rect.x + control.rect.w / 2, control.rect.y + control.rect.h / 2);
  };
  const paint = (count = 1) => {
    for (let i = 0; i < count; i++) frames.shift()?.(time += 70);
  };
  const enterMenu = async () => { await game.load(); await game.preloadBattle(); act('enter'); };
  // Expose the live simulation only to verify the actual side effects of UI actions.
  const running = game as unknown as { state: BattleState; challenge?: ChallengeState; story?: StoryState };
  return { game, act, paint, enterMenu, running, labels, pictures, phase: () => phase, controls: () => controls };
}

function memorySave(initial?: HeroCollectionSave) {
  let saved = initial, writes = 0;
  return { load: () => saved, save: (value: HeroCollectionSave) => { saved = structuredClone(value); writes++; }, writes: () => writes };
}

test('old recruitment saves get a valid five-hero default; current saves filter bad IDs, ownership and duplicates', () => {
  const fresh = new HeroCollection();
  assert.deepEqual(fresh.lineup, defaultLineup);
  assert.equal(fresh.toggle(SCIENTIST), 'locked');
  const legacy = new HeroCollection(undefined, [SCIENTIST]);
  assert.deepEqual(legacy.lineup, [SCIENTIST, ...defaultLineup.slice(0, 4)]);
  const restored = new HeroCollection({ version: 1, recruited: ['constructor', SCIENTIST, SCIENTIST],
    lineup: [null, SCIENTIST, ...STANDARD_HERO_POOL, SCIENTIST] });
  assert.deepEqual(restored.recruited, [SCIENTIST]);
  assert.deepEqual(restored.lineup, legacy.lineup);
  assert.deepEqual(new HeroCollection({ version: 1, lineup: ['__proto__', SCIENTIST] }).lineup, defaultLineup);
  assert.deepEqual(new HeroCollection({ version: 1, lineup: [selected] }, [SCIENTIST]).lineup, [selected]);
});

test('all heroes and controls fit safe areas in portrait, landscape and the desktop preview', () => {
  const insets = { top: 20, bottom: 16, left: 4, right: 8 };
  for (const [width, height] of [[320, 568], [390, 844], [844, 390], [720, 1600]]) {
    const { cards, controls } = heroesLayout({ width, height, dpr: 1, insets }, new HeroCollection(), 'failed');
    assert.deepEqual(cards.map(card => card.hero), ALL_HEROES);
    assert.deepEqual(cards.filter(card => !card.owned).map(card => card.hero), [SCIENTIST, 'hero-brawler']);
    for (const [index, { rect, action }] of controls.entries()) {
      assert.ok(rect.x >= insets.left && rect.y >= insets.top && rect.w > 0 && rect.h > 0, action);
      assert.ok(rect.x + rect.w <= width - insets.right && rect.y + rect.h <= height - insets.bottom, action);
      for (const { rect: other } of controls.slice(index + 1)) {
        assert.ok(rect.x + rect.w <= other.x || other.x + other.w <= rect.x ||
          rect.y + rect.h <= other.y || other.y + other.h <= rect.y, action);
      }
    }
  }
});

test('lineup changes save and survive restart; limits, ownership and all three recruitment pools are enforced', async () => {
  const save = memorySave();
  const first = fixture({ heroSave: save });
  await first.enterMenu();
  // Open both modes once so the changes must reach previously constructed states.
  first.act('mode-versus'); first.act('back-modes');
  first.act('mode-challenge'); await flush(); first.act('back-modes');
  first.act('mode-heroes');
  assert.equal(first.phase(), 'heroes');
  const badges = () => first.controls().filter(control => control.action.startsWith('lineup:'));
  assert.equal(badges().length, Object.keys(HERO_NAMES).length);
  assert.equal(badges().filter(control => control.pressed).length, 5);
  assert.match(badges().find(control => control.disabled)?.label ?? '', /科学怪人.*未拥有/);
  first.game.act(heroAction(SCIENTIST));  // Even a direct action cannot select locked heroes.
  first.act(heroAction(selected));
  assert.equal(save.writes(), 0);
  for (const hero of defaultLineup.slice(1)) first.act(heroAction(hero));
  first.act(heroAction(defaultLineup[0]));
  assert.deepEqual(save.load()?.lineup, [defaultLineup[0]]);
  first.act(heroAction(selected)); first.act(heroAction(defaultLineup[0]));
  assert.deepEqual(save.load()?.lineup, [selected]);
  first.act('close-heroes');

  const second = fixture({ heroSave: save });
  await second.enterMenu(); second.act('mode-heroes');
  assert.deepEqual(second.controls().filter(control => control.pressed).map(control => control.action), [heroAction(selected)]);
  second.act('close-heroes');

  for (const [client, mode] of [[first, 'versus'], [first, 'challenge'], [second, 'story']] as const) {
    client.act(`mode-${mode}`);
    await flush();
    if (mode === 'story') client.paint(65);
    assert.equal(client.phase(), 'ready');
    client.act('start');
    const state = mode === 'versus' ? client.running.state : mode === 'challenge' ? client.running.challenge! : client.running.story!;
    assert.equal(state.combat.soldiers.some(unit => unit.team === 'ally' && unit.hero), false, 'do not auto deploy');
    client.act('refresh-heroes');
    assert.deepEqual(state.combat.progression?.cards.map(card => card.hero), [selected]);
    client.act('hero-card-1');
    assert.equal(state.combat.soldiers.find(unit => unit.team === 'ally' && unit.hero)?.hero, selected);
    if (mode === 'versus') {
      assert.ok(state.combat.actProgression('enemy', 'refresh-heroes'));
      assert.equal(state.combat.progressions.enemy?.cards.length, 3, 'enemy pool remains independent');
    }
    client.act('pause'); client.act('reset'); client.act('back-modes');
  }
});

test('story recruitment updates the collection, keeps the lineup unchanged across restart, and can be deployed once selected', async () => {
  let legacy = false;
  const storySave = { load: () => legacy, unlock: () => { legacy = true; } };
  const heroSave = memorySave();
  const client = fixture({ storySave, heroSave });
  await client.enterMenu(); client.act('mode-story'); await flush();
  const random = Math.random;
  try { Math.random = () => .10; client.paint(65); } // Deterministic successful roll within the existing 35% chance.
  finally { Math.random = random; }
  client.act('start');
  const { story } = client.running;
  story!.combat.result = 'won';
  story!.advance(.1);
  assert.equal(story!.outcome, 'recruited');
  assert.equal(legacy, true);
  assert.deepEqual(heroSave.load()?.recruited, [SCIENTIST]);
  assert.deepEqual(heroSave.load()?.lineup, defaultLineup);
  const restarted = fixture({ storySave, heroSave });
  await restarted.enterMenu(); restarted.act('mode-heroes');
  const scientist = restarted.controls().find(control => control.action === heroAction(SCIENTIST));
  assert.equal(scientist?.disabled, false);
  assert.equal(scientist?.pressed, false);
  for (const hero of defaultLineup.slice(1)) restarted.act(heroAction(hero));
  restarted.act(heroAction(SCIENTIST)); restarted.act(heroAction(defaultLineup[0]));
  restarted.act('close-heroes'); restarted.act('mode-challenge'); restarted.act('start');
  restarted.act('refresh-heroes'); restarted.act('hero-card-1');
  assert.ok(restarted.running.challenge!.combat.soldiers.some(unit => unit.team === 'ally' && unit.hero === SCIENTIST));
});

test('a legacy unlocked scientist remains usable with both assets missing, and reentering retries without writing the save', async () => {
  const requests = new Map<string, number>();
  let outage = true, storyWrites = 0;
  const never = new Promise<never>(() => {});
  const { act, phase, enterMenu, paint, pictures, running } = fixture({
    storySave: { load: () => true, unlock: () => { storyWrites++; } },
    heroSave: { load: () => ({ version: 1, lineup: [SCIENTIST] }), save: () => assert.fail('loading must not rewrite saves') },
    async loadImage(path) {
      requests.set(path, (requests.get(path) ?? 0) + 1);
      if (outage && path === PORTAL_ART.portrait) throw new Error('offline');
      if (outage && path === PORTAL_ART.first) throw new Error('missing body');
      if (!outage && path === PORTAL_ART.first) return never; // Slow optional art still cannot block entry.
      return image(path);
    },
  });
  await enterMenu(); act('mode-versus'); await flush();
  assert.equal(phase(), 'ready');
  act('start'); act('refresh-heroes'); paint();
  assert.equal(running.state.combat.progression?.cards[0]?.hero, SCIENTIST);
  act('hero-card-1'); paint();
  assert.ok(running.state.combat.soldiers.some(unit => unit.team === 'ally' && unit.hero === SCIENTIST));
  act('pause'); act('reset'); act('back-modes');
  outage = false;
  act('mode-challenge'); await flush();
  assert.equal(phase(), 'ready');
  assert.equal(requests.get(PORTAL_ART.portrait), 2);
  assert.equal(requests.get(PORTAL_ART.first), 2);
  act('start'); act('refresh-heroes'); paint();
  assert.ok(pictures.includes(PORTAL_ART.portrait), 'the retried picture is used in the offer');
  assert.equal(storyWrites, 0);
});

test('locked scientist art is not needed outside story or the collection; a portrait failure never blocks the portal or editing', async () => {
  let fails = true;
  const requests: string[] = [];
  const client = fixture({ async loadImage(path) {
    requests.push(path);
    if (fails && path === PORTAL_ART.portrait) throw new Error('portrait absent');
    return image(path);
  } });
  await client.enterMenu();
  client.act('mode-versus'); client.act('back-modes');
  assert.ok(!requests.some(path => path.startsWith('assets/story/')));
  client.act('mode-story'); await flush(); client.paint(65);
  assert.equal(client.phase(), 'ready');
  client.act('back-modes'); client.act('mode-heroes'); await flush(); client.paint();
  assert.ok(client.controls().some(control => control.action === 'retry-hero-portraits'));
  assert.ok(client.labels.includes('未拥有 · 剧情收服'));
  assert.equal(client.controls().find(control => control.action === heroAction(SCIENTIST))?.disabled, true);
  fails = false;
  client.act('retry-hero-portraits'); await flush(); client.paint();
  assert.ok(!client.controls().some(control => control.action === 'retry-hero-portraits'));
  assert.ok(client.pictures.includes(PORTAL_ART.portrait));
  assert.equal(client.controls().find(control => control.action === heroAction(SCIENTIST))?.disabled, true);
});

test('hero collection never draws obsolete standard portraits, including while current atlases load', async () => {
  const { drawHeroes } = await import('../src/app/heroes-screen.ts');
  const { heroAttackAtlases } = await import('../src/battle/hero-attack-atlas.ts');
  const old = { marker: 'obsolete' }, current = { marker: 'current' };
  const seen: string[] = [];
  const ctx = new Proxy({ drawImage: (image: {marker?:string}) => seen.push(image.marker ?? ''), createLinearGradient: () => ({addColorStop(){}}) },
    { get: (target,key) => key in target ? Reflect.get(target,key) : () => {} }) as unknown as CanvasRenderingContext2D;
  const collection = new HeroCollection();
  const view = { width: 390, height: 844, dpr: 1 };
  const portraits = { 'hero-cao-cao': old } as unknown as Parameters<typeof drawHeroes>[3];
  drawHeroes(ctx,view,undefined,portraits,collection,'loading',undefined);
  assert.ok(!seen.includes('obsolete'));
  drawHeroes(ctx,view,undefined,portraits,collection,'ready',undefined,
    { 'hero-cao-cao': { ...heroAttackAtlases['hero-cao-cao']!, image: current as unknown as CanvasImageSource } });
  assert.ok(seen.includes('current'));
  assert.ok(!seen.includes('obsolete'));
});
