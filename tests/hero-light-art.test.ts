import assert from 'node:assert/strict';
import test from 'node:test';
import { HeroCollection } from '../src/app/hero-collection.ts';
import { drawHeroes, heroesLayout } from '../src/app/heroes-screen.ts';
import { LAB_EPISODE, BRAWLER_EPISODE } from '../src/story/episode.ts';
import { STORY_TERRAIN } from '../src/story/assets.ts';

// Presentation changes must not replace the live collection or its interactions.
test('light collection retains selectable owned heroes and locked story heroes', () => {
  const collection = new HeroCollection();
  const view = { width: 390, height: 844, dpr: 1 };
  const layout = heroesLayout(view, collection, 'ready');
  const selected = layout.cards.filter(card => card.selected);
  const locked = layout.cards.filter(card => !card.owned);
  assert.equal(selected.length, 5);
  assert.ok(locked.length >= 2);
  assert.ok(selected.every(card => card.control.pressed && !card.control.disabled));
  assert.ok(locked.every(card => card.control.disabled));

  const labels: string[] = [];
  const colors: string[] = [];
  const noop = () => {};
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (_, key) => key === 'fillText' ? (label: string) => labels.push(label) :
      key === 'createLinearGradient' ? () => ({ addColorStop: noop }) : noop,
    set: (target, key, value) => { if (key === 'fillStyle' && typeof value === 'string') colors.push(value); target[String(key)] = value; return true; },
  }) as unknown as CanvasRenderingContext2D;
  drawHeroes(ctx, view, undefined, {}, collection, 'ready', undefined);
  assert.ok(colors.includes('#f8d398'));
  assert.ok(colors.includes('#775e6d'));
  assert.equal(labels.filter(label => label === '\u2605').length, selected.length);
  assert.equal(labels.filter(label => label === '\u9501').length, locked.length);
});

test('story episodes continue using their existing replace-in-place battlefield paths', () => {
  assert.equal(LAB_EPISODE.background, STORY_TERRAIN.scientist);
  assert.equal(BRAWLER_EPISODE.background, STORY_TERRAIN.brawler);
  assert.equal(STORY_TERRAIN.scientist, 'assets/story/scientist-battlefield.jpg');
  assert.equal(STORY_TERRAIN.brawler, 'assets/story/brawler-battlefield.jpg');
});
