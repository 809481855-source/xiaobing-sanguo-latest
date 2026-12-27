import assert from 'node:assert/strict';
import test from 'node:test';
import { BattleAudio } from '../src/battle/audio/audio.ts';
import { HERO_CARD_ACTIONS, HERO_REFRESH_COST, LORD_UPGRADE_COST } from '../src/battle/combat/player-progression.ts';
import type { PlayerProgression } from '../src/battle/combat/player-progression.ts';
import { BattleGame } from '../src/battle/game.ts';
import type { Action, Control, Rect } from '../src/battle/layout.ts';

const noop = () => {};

function feedbackGame() {
  const sounds: string[] = [];
  const pressed: number[][] = [];
  const highlights: number[][] = [];
  const circularPresses: string[] = [];
  const frames: Array<(time: number) => void> = [];
  let now = 100;
  let controls: Control[] = [];
  let stops = 0;
  const uiGains: number[] = [];
  const ctx = new Proxy({
    createLinearGradient: () => ({ addColorStop: noop }),
    createRadialGradient: () => ({ addColorStop: noop }),
    fillRect(x: number, y: number, w: number, h: number) { if (this.fillStyle === 'rgba(47,25,13,.17)') pressed.push([x, y, w, h]); },
    strokeRect(x: number, y: number, w: number, h: number) {
      if (this.strokeStyle === 'rgba(255,220,151,.85)' || this.strokeStyle === 'rgba(255,213,102,.95)') highlights.push([x, y, w, h]);
    },
    fill() { if (this.fillStyle === 'rgba(47,25,13,.30)') circularPresses.push(this.fillStyle); },
    fillStyle: '', strokeStyle: '',
  }, { get: (target, key) => Reflect.get(target, key) ?? noop }) as unknown as CanvasRenderingContext2D;
  const audio = new BattleAudio({
    now: () => now,
    createVoice(bus) {
      return {
        start(path, _loop, gain) { if (bus === 'ui') { sounds.push(path.split('/').at(-1)!); uiGains.push(gain); } },
        pause: noop, resume: noop,
        setVolume(gain) { if (bus === 'ui') uiGains.push(gain); },
        stop() { if (bus === 'ui') stops++; },
      };
    },
  });
  const game = new BattleGame({
    audio, manualBattleStart: true, surface: { width: 0, height: 0 }, context: ctx,
    requestFrame: frame => frames.push(frame), loadImage: async () => ({ width: 720, height: 1600 }) as CanvasImageSource,
    onControls: next => { controls = next; },
  });
  game.resize({ width: 360, height: 800, dpr: 1 });
  const find = (action: Action) => controls.find(control => control.action === action);
  const tap = (action: Action, fromInput = true) => { now += 100; game.act(action, fromInput); };
  const paint = () => { const next = frames.shift(); assert.ok(next); next(now); };
  const progress = () => (game as unknown as { activeState: { combat: { progression: PlayerProgression } } }).activeState.combat.progression;
  return { game, audio, sounds, pressed, highlights, circularPresses, uiGains, stops: () => stops, find, tap, paint, progress };
}

const inset = ({ x, y, w, h }: Rect) => [x + 2, y + 2, w - 4, h - 4];

test('button feedback releases cleanly, and menu/panel tones obey mute, volume and visibility', async () => {
  const { game, audio, sounds, pressed, uiGains, stops, tap, find, paint } = feedbackGame();
  await game.load();
  const rect = find('open-settings')!.rect;
  game.previewPress(rect.x + rect.w / 2, rect.y + rect.h / 2);
  paint();
  assert.deepEqual(pressed, [], 'login uses the pressed PSD sprite instead of a rectangular overlay');
  assert.deepEqual(sounds, [], 'pressing should not play a success sound before release');
  pressed.length = 0;
  game.releasePress();
  paint();
  assert.deepEqual(pressed, []);

  tap('open-settings');
  assert.deepEqual(sounds, ['ui-open.wav']);
  tap('open-settings');
  audio.setVolume('effects', 50);
  assert.equal(uiGains.at(-1), .10);
  tap('close-settings');
  assert.equal(uiGains.at(-1), .10);
  tap('open-settings');
  const beforeMute = stops();
  tap('toggle-effects');
  assert.equal(stops(), beforeMute + 1);
  tap('close-settings');
  assert.deepEqual(sounds, ['ui-open.wav', 'ui-close.wav', 'ui-open.wav']);
  tap('open-settings');
  tap('toggle-effects');
  tap('close-settings');
  tap('enter');
  assert.deepEqual(sounds.slice(-3), ['ui-click.wav', 'ui-close.wav', 'ui-click.wav']);
  const beforeHide = stops();
  game.setVisible(false);
  audio.playUi('ui-upgrade');
  assert.equal(stops(), beforeHide + 1);
  assert.equal(sounds.at(-1), 'ui-click.wav');
});

for (const mode of ['mode-versus', 'mode-challenge'] as const) {
  test(`${mode}: shared progression rewards only accepted refreshes and upgrades`, async () => {
    const { game, sounds, highlights, tap, find, paint, progress } = feedbackGame();
    await game.load();
    await game.preloadBattle();
    tap('enter');
    tap(mode);
    tap('start');
    sounds.length = 0;
    assert.ok(find('upgrade-lord')?.disabled);
    tap('upgrade-lord');
    assert.deepEqual(sounds, []);
    assert.equal(progress().lordLevel, 1);
    tap('refresh-heroes');
    assert.deepEqual(sounds, ['ui-refresh.wav']);
    paint();
    assert.deepEqual(highlights, HERO_CARD_ACTIONS.flatMap(action => find(action) ? [inset(find(action)!.rect)] : []));
    tap('refresh-heroes');
    assert.deepEqual(sounds, ['ui-refresh.wav'], 'a pending card selection blocks refresh');
    tap('hero-card-1');
    assert.equal(sounds.at(-1), 'ui-click.wav');
    tap('refresh-heroes');
    assert.equal(sounds.at(-1), 'ui-click.wav', 'unaffordable refresh cannot play a success tone');

    progress().coins = LORD_UPGRADE_COST;
    tap('upgrade-lord');
    assert.equal(progress().lordLevel, 2);
    assert.equal(sounds.at(-1), 'ui-upgrade.wav');
    highlights.length = 0;
    paint();
    assert.equal(highlights.length, 1);
    tap('upgrade-lord');
    assert.deepEqual(sounds.slice(-2), ['ui-click.wav', 'ui-upgrade.wav']);

    progress().coins = HERO_REFRESH_COST;
    tap('refresh-heroes');
    const upgrade = progress().cards.findIndex(({ kind }) => kind === 'upgrade');
    assert.ok(upgrade >= 0);
    tap(HERO_CARD_ACTIONS[upgrade]);
    assert.equal(sounds.at(-1), 'ui-upgrade.wav');
    const beforePause = sounds.length;
    tap('pause', false);
    assert.equal(sounds.length, beforePause, 'automatic lifecycle actions cannot play UI feedback');
    game.setVisible(false);
  });
}

test('fast duplicate button sounds are dropped and new sounds replace the UI voice without touching the combat bus', () => {
  let clock = 100;
  const calls: string[] = [];
  const audio = new BattleAudio({
    now: () => clock,
    createVoice(bus) {
      calls.push(`create:${bus}`);
      return {
        start: path => calls.push(`start:${path.split('/').at(-1)}`), pause: noop, resume: noop, setVolume: noop,
        stop: () => calls.push(`stop:${bus}`),
      };
    },
  });
  audio.activate();
  audio.enter('running');
  calls.length = 0;
  audio.playFrame([{ at: 1, cue: 'hero-hit' }]);
  audio.playUi('ui-refresh');
  clock += 10;
  audio.playUi('ui-refresh');
  audio.playUi('ui-click');
  audio.playUi('ui-upgrade');
  assert.deepEqual(calls, ['create:hit', 'start:combat-hero-contact.wav', 'create:ui', 'stop:ui',
    'start:ui-refresh.wav', 'stop:ui', 'start:ui-upgrade.wav']);
});

test('all screens and modal buttons show a short tap even when release precedes the next frame', async () => {
  const { game, find, tap, paint, pressed } = feedbackGame();
  await game.load();
  await game.preloadBattle();
  const check = async (action: Action) => {
    const control = find(action)!;
    assert.ok(control && !control.disabled, `missing enabled control ${action}`);
    const { x, y, w, h } = control.rect;
    pressed.length = 0;
    game.previewPress(x + w / 2, y + h / 2);
    game.releasePress(true);
    paint();
    assert.ok(pressed.some(p => p[0] === x + 2 && p[1] === y + 2), `${action} has press feedback`);
    await new Promise(resolve => setTimeout(resolve, 140));
    pressed.length = 0;
    paint();
    assert.equal(pressed.length, 0, `${action} feedback clears`);
  };
  tap('open-settings');
  await check('close-settings');
  tap('close-settings');
  tap('enter');
  await check('mode-challenge');
  tap('mode-challenge');
  await check('start');
  tap('start');
  await check('pause');
  tap('pause');
  await check('resume');
  game.setVisible(false);
});

test('press feedback is cancelled when the control disappears or interaction is cancelled', async () => {
  const { game, find, tap, paint, pressed } = feedbackGame();
  await game.load();
  const settings = find('open-settings')!.rect;
  game.previewPress(settings.x + settings.w / 2, settings.y + settings.h / 2);
  game.releasePress(true);
  tap('open-settings');
  pressed.length = 0;
  paint();
  assert.deepEqual(pressed, [], 'old control must not shade a newly opened dialog');
  const close = find('close-settings')!.rect;
  game.previewPress(close.x + close.w / 2, close.y + close.h / 2);
  game.releasePress();
  pressed.length = 0;
  paint();
  assert.deepEqual(pressed, [], 'cancel clears immediately');
  game.setVisible(false);
});


test('auto battle uses circular press feedback and still toggles on release', async () => {
  const { game, find, tap, paint, pressed, circularPresses } = feedbackGame();
  await game.load();
  await game.preloadBattle();
  tap('enter'); tap('mode-challenge'); tap('start');
  const control = find('toggle-auto-battle')!;
  assert.equal(control.pressed, false);
  const { x, y, w, h } = control.rect;
  game.previewPress(x + w / 2, y + h / 2);
  pressed.length = 0; circularPresses.length = 0;
  paint();
  assert.ok(circularPresses.length > 0);
  assert.deepEqual(pressed, [], 'round control must not display rectangular feedback');
  game.releasePress(true);
  game.press(x + w / 2, y + h / 2);
  assert.equal(find('toggle-auto-battle')?.pressed, true);
  game.setVisible(false);
});
