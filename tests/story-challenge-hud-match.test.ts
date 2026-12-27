import assert from 'node:assert/strict';
import test from 'node:test';
import { challengeLayout, drawChallengeHud } from '../src/challenge/hud.ts';
import { ChallengeState } from '../src/challenge/state.ts';
import { BRAWLER_EPISODE, LAB_EPISODE, StoryState } from '../src/story/episode.ts';
import type { Art } from '../src/battle/art.ts';
import type { Viewport } from '../src/battle/layout.ts';

test('story and challenge use identical wave, progress and pause geometry across safe areas', () => {
  const challenge = new ChallengeState();
  challenge.action('start');
  const stories = [LAB_EPISODE, BRAWLER_EPISODE].map(episode => {
    const state = new StoryState(episode, [], () => {});
    state.action('start');
    return state;
  });
  const views: Viewport[] = [
    { width: 390, height: 844, dpr: 1 },
    { width: 320, height: 568, dpr: 1, insets: { top: 24, bottom: 12, left: 3, right: 3 } },
    { width: 390, height: 844, dpr: 1, capsule: { x: 280, y: 8, w: 90, h: 32 } },
  ];
  for (const view of views) {
    const expected = challengeLayout(view, challenge);
    for (const story of stories) {
      const actual = challengeLayout(view, story);
      for (const key of ['header', 'bar', 'progressFill', 'marker', 'clock', 'pauseFace'] as const) {
        assert.deepEqual(actual[key], expected[key], key);
      }
      assert.deepEqual(actual.controls[0].rect, expected.controls[0].rect);
      assert.equal(story.combat.timeLimit, undefined, 'story remains untimed');
      assert.equal(challenge.combat.timeLimit, 180, 'challenge retains countdown');
    }
  }
});

test('both story chapters reuse the challenge HUD images without adding a countdown', () => {
  const images = new Map<object, string>();
  const hud: Record<string, object> = {};
  for (const name of ['challenge-wave', 'challenge-progress-base', 'challenge-progress-fill', 'challenge-progress-marker', 'pause-button']) {
    const image = {}; images.set(image, name); hud[name] = image;
  }
  const drawn: string[] = [], labels: string[] = [];
  const noop = () => {};
  const ctx = new Proxy({}, { get: (_, key) => {
    if (key === 'drawImage') return (image: object) => { const name = images.get(image); if (name) drawn.push(name); };
    if (key === 'fillText' || key === 'strokeText') return (label: string) => labels.push(label);
    return noop;
  } }) as CanvasRenderingContext2D;
  const art = { hud } as unknown as Art;
  for (const episode of [LAB_EPISODE, BRAWLER_EPISODE]) {
    drawn.length = labels.length = 0;
    const story = new StoryState(episode, [], () => {});
    story.action('start');
    drawChallengeHud(ctx, art, { width: 390, height: 844, dpr: 1 }, story);
    for (const name of ['challenge-wave', 'challenge-progress-base', 'challenge-progress-marker', 'pause-button']) assert.ok(drawn.includes(name), name);
    assert.ok(labels.includes('0%'));
    assert.ok(!labels.some(label => /^\d\d:\d\d$/.test(label)), 'story must not display a countdown');
  }
});
