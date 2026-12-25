import { HERO_COLLECTION_SAVE_KEY } from '../app/hero-collection.ts';
import { STORY_SAVE_KEY } from '../story/episode.ts';
import { BattleGame } from '../battle/game.ts';
import { setupLocalStoryBossHp } from './local-story-boss-hp.ts';
import { createWebAudio } from './web-audio.ts';
import { PREVIEW_VIEW, previewControlStyle, previewPauseControlStyle, setupWebPreview } from './web-preview.ts';
import { webResources } from './web-images.ts';
import { createImageLoader } from '../battle/image-loader.ts';
import { createBattlePreloader, preloadRuntime, preloadWebAudio, preloadWebEntry, retryStartup } from './startup-preload.ts';

document.querySelector<HTMLElement>('#startup-loading')!.dataset.booted = 'true';
const root = document.querySelector<HTMLElement>('#battle')!;
const canvas = document.querySelector<HTMLCanvasElement>('#battle-canvas')!;
const buttons = document.querySelector<HTMLElement>('#battle-controls')!;
const loading = document.querySelector<HTMLElement>('#battle-status')!;
const options = new URLSearchParams(location.search);
const artOnly = options.get('art') === '1';
const storyBossHp = artOnly ? undefined : setupLocalStoryBossHp(root);


async function start() {
  const context = canvas.getContext('2d', { alpha: false });
  if (!context) throw new Error('Canvas 2D is unavailable');
  const resources = webResources(document);
  const parallel = resources.offline ? 4 : 8;
  const images = createImageLoader(resources.loadImage, parallel);
  const overlay = document.querySelector<HTMLElement>('#startup-loading')!;
  const label = document.querySelector<HTMLElement>('#startup-label')!;
  const fill = document.querySelector<HTMLElement>('#startup-fill')!;
  const track = document.querySelector<HTMLElement>('#startup-track')!;
  const updateProgress = (percent: number, message: string) => {
    label.textContent = `${message} ${percent}%`;
    fill.style.width = `${percent}%`;
    track.setAttribute('aria-valuenow', String(percent));
    overlay.dataset.progressAt = String(Date.now());
  };
  const sound = artOnly ? undefined : createWebAudio(undefined, { requireTrustedGesture: true });
  const input = <T>(event: Event, action: () => T) => sound ? sound.withGesture(event, action) : action();
  // Menu is usable as soon as login art is ready; gameplay remains gated on
  // the same mandatory battle assets, prepared once in the background.
  const prepareBattleAssets = createBattlePreloader(async () => {
    await preloadRuntime(images, () => Promise.resolve(), () => {}, {
      parallel, excludeAudio: true, prioritizeEntry: true, prepareFirstMap: () => game.preloadFirstBackground(),
      retry: (error, attempt) => {
        console.warn('战斗资源加载失败，正在重试', error);
        if (attempt >= 3) throw error; // Return to the mode menu for a manual retry.
      },
    });
  });
  const game = new BattleGame({
    surface: canvas, context, artOnly, audio: sound?.audio, prepareBattleAssets,
    storyBossHp: storyBossHp?.current,
    storySave: { load: () => window.localStorage.getItem(STORY_SAVE_KEY) === '1', unlock: () => window.localStorage.setItem(STORY_SAVE_KEY, '1') },
    heroSave: {
      load: () => JSON.parse(window.localStorage.getItem(HERO_COLLECTION_SAVE_KEY) ?? 'null'),
      save: value => window.localStorage.setItem(HERO_COLLECTION_SAVE_KEY, JSON.stringify(value)),
    },
    hitStampBudget: window.matchMedia('(pointer: coarse)').matches ? 2 : undefined,
    requestFrame: callback => window.requestAnimationFrame(callback),
    loadImage: images,
    onControls(controls, phase) {
      const hasFocus = buttons.contains(document.activeElement) && document.activeElement?.matches(':focus-visible');
      root.dataset.phase = phase;
      storyBossHp?.showInMenu(phase === 'menu');
      const keys = controls.map(ctl => ctl.action).join(',');
      if (buttons.dataset.keys !== keys) {
        buttons.replaceChildren(...controls.map(ctl => {
          if (ctl.volume !== undefined) {
            const slider = document.createElement('input');
            slider.type = 'range';
            slider.dataset.action = ctl.action;
            slider.min = '0'; slider.max = '100'; slider.step = '1';
            slider.addEventListener('input', event => input(event, () => game.setVolume(ctl.action, slider.valueAsNumber, false)));
            slider.addEventListener('change', event => input(event, () => game.setVolume(ctl.action, slider.valueAsNumber, true)));
            return slider;
          }
          const button = document.createElement('button');
          button.type = 'button';
          button.dataset.action = ctl.action;
          button.addEventListener('click', event => input(event, () => game.act(ctl.action, event.isTrusted)));
          return button;
        }));
        buttons.dataset.keys = keys;
        if (hasFocus) buttons.querySelector('button')?.focus();
      }
      controls.forEach(({ action, rect, label, pressed, volume, disabled }, index) => {
        const control = buttons.children[index] as HTMLButtonElement | HTMLInputElement;
        control.disabled = disabled ?? false;
        if (volume !== undefined && control instanceof HTMLInputElement) {
          control.setAttribute('aria-label', label);
          control.setAttribute('aria-valuetext', `${volume}%`);
          if (control.valueAsNumber !== volume) control.value = String(volume);
        } else {
          if (control.textContent !== label) control.textContent = label;
          if (pressed !== undefined) control.setAttribute('aria-pressed', String(pressed));
        }
        Object.assign(control.style, action === 'pause' ? previewPauseControlStyle(rect) : previewControlStyle(rect));
        // The transparent overlay must accept the full rectangular 44px target.
        control.style.borderRadius = action === 'pause' ? '0' : '';
      });
    },
  });
  const onRetry = (error: unknown) => {
    console.warn('启动资源加载失败，自动重试', error);
    label.textContent = '网络不稳定，正在自动重试，请保持页面打开';
    overlay.dataset.progressAt = String(Date.now());
  };
  await retryStartup(() => preloadWebEntry(images, (done, total) => {
    updateProgress(Math.floor(done / total * 99), '正在加载首页图片');
  }), onRetry);
  if (sound) {
    const unlock = (event: Event) => { if (event.isTrusted) input(event, () => sound.audio.activate()); };
    root.addEventListener('pointerup', unlock);
    window.addEventListener('keydown', unlock);
  }
  canvas.addEventListener('click', event => {
    const { left, top, width, height } = canvas.getBoundingClientRect();
    if (event.isTrusted && width > 0 && height > 0) input(event, () => game.press((event.clientX - left) * PREVIEW_VIEW.width / width,
      (event.clientY - top) * PREVIEW_VIEW.height / height));
  });
  setupWebPreview(dpr => game.resize({ ...PREVIEW_VIEW, dpr }));
  window.addEventListener('keydown', e => input(e, () => {
    if (e.key !== 'Escape' || e.repeat) return;
    if (buttons.querySelector('[data-action="close-settings"]')) game.act('close-settings');
    else if (root.dataset.phase === 'heroes') game.act('close-heroes');
    else if (root.dataset.phase === 'arranging') game.act('confirm');
    else if (root.dataset.phase === 'paused') game.act('resume');
    else game.act('pause', e.isTrusted);
  }));
  document.addEventListener('visibilitychange', () => game.setVisible(!document.hidden));
  window.addEventListener('pagehide', () => game.setVisible(false));
  window.addEventListener('pageshow', () => game.setVisible(!document.hidden));
  game.setVisible(!document.hidden);
  await retryStartup(() => game.load(), onRetry);
  // A hidden WebView may suspend animation frames; do not block the entry indefinitely.
  await Promise.race([new Promise<void>(resolve => requestAnimationFrame(() => resolve())),
    new Promise<void>(resolve => setTimeout(resolve, 250))]);
  updateProgress(100, '加载完成');
  overlay.hidden = true;
  if (sound) void preloadWebAudio(path => resources.loadAudio(path, sound.prepare)).finally(() => sound.finishPreload());
  if (!artOnly) void prepareBattleAssets().catch(() => { /* Mode selection can retry. */ });
}

Promise.resolve().then(start).then(() => { loading.hidden = true; root.dataset.loaded = 'true'; }).catch(error => {
  console.error(error);
  const label = document.querySelector<HTMLElement>('#startup-label');
  if (label) label.textContent = '启动遇到问题，正在自动重新加载';
  setTimeout(() => location.reload(), 5000);
});
