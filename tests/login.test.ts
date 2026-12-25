import assert from 'node:assert/strict';
import test from 'node:test';
import { BattleAudio } from '../src/battle/audio/audio.ts';
import type { AudioSettings } from '../src/battle/audio/settings.ts';
import { BattleGame } from '../src/battle/game.ts';
import type { Control } from '../src/battle/layout.ts';
import { LOGIN_IMAGES, LOGIN_PSD_SIZE, LOGIN_PSD_BUTTONS, drawLogin, loginArtworkRect } from '../src/battle/login.ts';
import { loginLayout } from '../src/battle/login-settings.ts';
import { restoreAudioSettings } from '../src/battle/audio/settings.ts';

test('PSD artwork and interactive regions share the same undistorted 720x1600 layout', () => {
  assert.equal(LOGIN_IMAGES[1], 'assets/login/login-psd.jpg');
  const image = { path: LOGIN_IMAGES[1] } as unknown as CanvasImageSource;
  for (const [width, height] of [[390, 844], [720, 1600], [320, 568], [360, 800]]) {
    const drawn: { image: CanvasImageSource; x: number; y: number; w: number; h: number }[] = [];
    const labels: string[] = [];
    const ctx = new Proxy({}, { get: (_, key) => {
      if (key === 'drawImage') return (image: CanvasImageSource, x: number, y: number, w: number, h: number) => drawn.push({ image, x, y, w, h });
      if (key === 'fillText') return (text: string) => labels.push(text);
      return () => undefined;
    } }) as unknown as CanvasRenderingContext2D;
    const view = { width, height, dpr: 1 };
    drawLogin(ctx, view, image);
    assert.equal(drawn.length, 1);
    assert.equal(drawn[0].image, image);
    assert.ok(Math.abs(drawn[0].w / drawn[0].h - LOGIN_PSD_SIZE.width / LOGIN_PSD_SIZE.height) < 1e-10);
    assert.ok(drawn[0].w <= width && drawn[0].h <= height);
    assert.deepEqual(labels, []);
    const controls = loginLayout(view, restoreAudioSettings()).controls;
    assert.deepEqual(controls[0].rect, loginArtworkRect(view, LOGIN_PSD_BUTTONS.enter));
    const settingsArt = loginArtworkRect(view, LOGIN_PSD_BUTTONS.settings);
    const touch = controls[1].rect;
    assert.ok(touch.w >= settingsArt.w && touch.h >= settingsArt.h);
    assert.ok(Math.abs(touch.x + touch.w / 2 - settingsArt.x - settingsArt.w / 2) < 1e-9);
    assert.ok(Math.abs(touch.y + touch.h / 2 - settingsArt.y - settingsArt.h / 2) < 1e-9);
  }
});

test('login settings gate battle entry and save music and effects independently', async () => {
  const saved: AudioSettings[] = [];
  const noop = () => {};
  const audio = new BattleAudio({
    createVoice: () => ({ start: noop, setVolume: noop, resume: noop, pause: noop, stop: noop }),
    saveSettings: value => saved.push(value),
  });
  let controls: Control[] = [];
  const game = new BattleGame({
    context: {} as CanvasRenderingContext2D, surface: { width: 0, height: 0 },
    manualBattleStart: true, requestFrame: noop, loadImage: async () => ({} as CanvasImageSource), audio,
    onControls: next => { controls = next; },
  });
  game.resize({ width: 390, height: 844, dpr: 1 });
  await game.load();
  assert.deepEqual(controls.map(({ action }) => action), ['enter', 'open-settings']);
  game.act('open-settings');
  game.act('enter');
  const slider = controls.find(({ action }) => action === 'volume-music')!.rect;
  const x = slider.x + slider.w / 2;
  assert.equal(game.volumeAt(x, slider.y + 12), 'volume-music');
  game.dragVolume('volume-music', x, false);
  assert.equal(audio.settings.music.volume, 50);
  assert.equal(saved.length, 0);
  game.dragVolume('volume-music', x, true);
  game.act('toggle-effects');
  assert.deepEqual(saved.at(-1), { music: { enabled: true, volume: 50 }, effects: { enabled: false, volume: 100 } });
  game.act('close-settings');
  game.act('enter');
  assert.deepEqual(controls.map(({ action }) => action), ['mode-versus', 'mode-challenge', 'mode-story', 'mode-heroes']);
  game.act('mode-versus');
  await game.preloadBattle();
  assert.ok(controls.some(({ action }) => action === 'start'));
  assert.ok(!controls.some(({ action }) => action === 'open-settings'));
});
