import assert from 'node:assert/strict';
import test from 'node:test';
import { BattleGame } from '../src/battle/game.ts';
import { BattleAudio } from '../src/battle/audio/audio.ts';
import { restoreAudioSettings } from '../src/battle/audio/settings.ts';
import type { AudioSettings } from '../src/battle/audio/settings.ts';
import { loginLayout, volumeFromX } from '../src/battle/login-settings.ts';
import type { Control, Phase } from '../src/battle/layout.ts';

const view = { width: 360, height: 840, dpr: 1, insets: { left: 4, right: 5, top: 32, bottom: 24 } };

test('the settings overlay keeps two independent sliders and controls within the login safe area', () => {
  const defaults = restoreAudioSettings();
  const login = loginLayout(view, defaults);
  assert.deepEqual(login.controls.map(control => control.action), ['enter', 'open-settings']);
  const { controls } = loginLayout(view, defaults, true);
  assert.deepEqual(controls.map(control => control.action), ['toggle-music', 'volume-music', 'toggle-effects', 'volume-effects', 'close-settings']);
  for (const { rect } of [...login.controls, ...controls]) {
    assert.ok(rect.x >= view.insets.left && rect.x + rect.w <= view.width - view.insets.right);
    assert.ok(rect.y >= view.insets.top && rect.y + rect.h <= view.height - view.insets.bottom);
  }
  const slider = controls[1].rect;
  assert.equal(volumeFromX(slider, slider.x - 30), 0);
  assert.equal(volumeFromX(slider, slider.x + slider.w / 2), 50);
  assert.equal(volumeFromX(slider, slider.x + slider.w + 30), 100);
});

test('settings save only on commit and never become controls of deployment, battle or pause', async () => {
  const saves: AudioSettings[] = [];
  const noop = () => undefined;
  const audio = new BattleAudio({
    saveSettings(settings) { saves.push(settings); },
    createVoice: () => ({ start: noop, setVolume: noop, resume: noop, pause: noop, stop: noop }),
  });
  let controls: Control[] = [];
  let phase: Phase = 'ready';
  const game = new BattleGame({
    audio, surface: { width: 0, height: 0 }, context: {} as CanvasRenderingContext2D,
    manualBattleStart: true, requestFrame: noop, loadImage: async () => ({} as CanvasImageSource),
    onControls(next, nextPhase) { controls = next; phase = nextPhase; },
  });
  game.resize(view);
  await game.load();
  await game.preloadBattle();
  game.act('open-settings');
  const musicSlider = controls.find(control => control.action === 'volume-music')!;
  const { x, y, w } = musicSlider.rect;
  assert.equal(game.volumeAt(x + 10, y + 5), 'volume-music');
  game.dragVolume('volume-music', x + w / 2, false);
  assert.equal(audio.settings.music.volume, 50);
  assert.equal(audio.settings.effects.volume, 100);
  assert.equal(saves.length, 0);
  game.dragVolume('volume-music', x + w / 2, true);
  game.act('toggle-effects');
  assert.deepEqual(saves.at(-1), { music: { enabled: true, volume: 50 }, effects: { enabled: false, volume: 100 } });
  game.act('enter');
  assert.ok(controls.some(control => control.action === 'volume-music'));
  game.act('close-settings');
  game.act('enter');
  assert.deepEqual(controls.map(control => control.action), ['mode-versus', 'mode-challenge', 'mode-story', 'mode-heroes']);
  game.act('mode-versus');
  assert.deepEqual(controls.map(control => control.action), ['start', 'back-modes']);
  game.act('start');
  assert.equal(phase, 'running');
  assert.deepEqual(controls.map(control => control.action), ['pause', 'upgrade-lord', 'refresh-heroes', 'toggle-auto-battle']);
  game.act('open-settings');
  game.setVolume('volume-effects', 0, true);
  assert.equal(audio.settings.effects.volume, 100);
  game.act('pause');
  assert.equal(phase, 'paused');
  assert.deepEqual(controls.map(control => control.action), ['resume', 'reset']);
});
