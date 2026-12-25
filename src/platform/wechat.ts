import { HERO_COLLECTION_SAVE_KEY } from '../app/hero-collection.ts';
import { STORY_SAVE_KEY } from '../story/episode.ts';
import { BattleGame } from '../battle/game.ts';
import { createWechatAudio } from './wechat-audio.ts';
import { BATTLE_PACKAGE, wechatAssetPackage, wechatAssetPath } from './wechat-package.ts';
import { createImageLoader } from '../battle/image-loader.ts';
import { preloadRuntime, retryStartup, startupProgressLayout, startupStageLayout } from './startup-preload.ts';
import type { InnerAudio } from './wechat-audio.ts';
import { clamp } from '../battle/layout.ts';
import type { Rect, Viewport } from '../battle/layout.ts';

type Bounds = { left: number; top: number; right: number; bottom: number };
type WindowInfo = { windowWidth: number; windowHeight: number; pixelRatio: number; screenTop?: number; safeArea?: Bounds };
type Touch = { identifier?: number; clientX?: number; clientY?: number; pageX?: number; pageY?: number };
type TouchEvent = { changedTouches: Touch[] };
type NativeImage = CanvasImageSource & { src: string; onload: () => void; onerror: () => void };
type NativeCanvas = HTMLCanvasElement & {
  createImage?: () => NativeImage;
  requestAnimationFrame?: (callback: (time: number) => void) => number;
};

declare const wx: {
  createCanvas(): NativeCanvas;
  createImage?(): NativeImage;
  loadSubpackage?(options: { name: string; success: () => void; fail: (error: { errMsg?: string }) => void }): unknown;
  createInnerAudioContext?(): InnerAudio;
  getFileSystemManager?(): { access(options: { path: string; success: () => void; fail: (error: { errMsg?: string }) => void }): void };
  getStorageSync?(key: string): unknown;
  setStorageSync?(key: string, value: unknown): void;
  onAudioInterruptionBegin?(callback: () => void): void;
  onAudioInterruptionEnd?(callback: () => void): void;
  getWindowInfo?(): WindowInfo;
  getSystemInfoSync(): WindowInfo;
  getMenuButtonBoundingClientRect?(): Bounds;
  onWindowResize?(callback: () => void): void;
  onTouchStart(callback: (event: TouchEvent) => void): void;
  onTouchMove?(callback: (event: TouchEvent) => void): void;
  onTouchEnd(callback: (event: TouchEvent) => void): void;
  onTouchCancel?(callback: () => void): void;
  onHide(callback: () => void): void;
  onShow(callback: () => void): void;
};

function viewport(): Viewport {
  const data = wx.getWindowInfo?.() ?? wx.getSystemInfoSync();
  const { windowWidth: width, windowHeight: height, pixelRatio: dpr, safeArea: safe } = data;
  const screenTop = data.screenTop ?? 0;
  const insets = safe && {
    top: clamp(safe.top - screenTop, 0, height), bottom: clamp(height - (safe.bottom - screenTop), 0, height),
    left: clamp(safe.left, 0, width), right: clamp(width - safe.right, 0, width),
  };
  let capsule: Rect | undefined;
  try {
    const menu = wx.getMenuButtonBoundingClientRect?.();
    if (menu && menu.right > menu.left && menu.bottom > menu.top) {
      capsule = { x: menu.left, y: menu.top - screenTop, w: menu.right - menu.left, h: menu.bottom - menu.top };
    }
  } catch { /* Some development or older client surfaces do not expose the capsule. */ }
  return { width, height, dpr, insets, capsule };
}

function boot() {
  // The first Canvas created by the Mini Game is the screen Canvas.
  const canvas = wx.createCanvas();
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas 2D is unavailable');
  let status: string | undefined = '正在加载游戏资源 0%';
  let progress = 0;
  const drawStatus = () => {
    if (!status) return;
    const { width, height } = viewport();
    context.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
    context.fillStyle = '#211713';
    context.fillRect(0, 0, width, height);
    const stage = startupStageLayout(width, height);
    context.fillStyle = '#ffffff';
    context.fillRect(stage.x, stage.y, stage.w, stage.h);
    context.fillStyle = '#555555';
    context.textAlign = 'center'; context.textBaseline = 'middle';
    const bar = startupProgressLayout(width, height);
    context.font = `${bar.font}px sans-serif`;
    context.fillText(status, bar.labelX, bar.labelY);
    context.fillStyle = '#e7e7e7'; context.fillRect(bar.x, bar.y, bar.w, bar.h);
    context.fillStyle = '#e6a756'; context.fillRect(bar.x, bar.y, bar.w * progress, bar.h);
  };
  const packages = new Map<string, Promise<void>>();
  const loadPackage = (name?: string) => {
    if (!name || !wx.loadSubpackage) return Promise.resolve();
    let load = packages.get(name);
    if (!load) {
      load = new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`Subpackage timed out: ${name}`)), 30000);
        wx.loadSubpackage!({ name, success: () => { clearTimeout(timer); resolve(); },
          fail: error => { clearTimeout(timer); reject(new Error(error.errMsg ?? `Unable to load ${name}`)); } });
      }).catch(error => { packages.delete(name); throw error; });
      packages.set(name, load);
    }
    return load;
  };
  const loadImage = createImageLoader(async source => {
      const name = wechatAssetPackage(source);
      if (name) await loadPackage(name);
      const src = wechatAssetPath(source);
      return new Promise((resolve, reject) => {
        const image = wx.createImage?.() ?? canvas.createImage?.();
        if (!image) return reject(new Error('Native image loader is unavailable'));
        const timer = setTimeout(() => reject(new Error(`Image timed out: ${src}`)), 20000);
        image.onload = () => { clearTimeout(timer); resolve(image); };
        image.onerror = () => { clearTimeout(timer); reject(new Error(`Unable to load ${src}`)); };
        image.src = src;
      });
  }, 4);
  const game = new BattleGame({
    surface: canvas, context, audio: createWechatAudio(wx),
    storySave: { load: () => wx.getStorageSync?.(STORY_SAVE_KEY) === true, unlock: () => wx.setStorageSync?.(STORY_SAVE_KEY, true) },
    heroSave: wx.setStorageSync ? {
      load: () => wx.getStorageSync?.(HERO_COLLECTION_SAVE_KEY),
      save: value => wx.setStorageSync!(HERO_COLLECTION_SAVE_KEY, value),
    } : undefined,
    requestFrame: callback => {
      const draw = (time: number) => { callback(time); drawStatus(); };
      if (typeof requestAnimationFrame === 'function') return requestAnimationFrame(draw);
      if (typeof canvas.requestAnimationFrame === 'function') return canvas.requestAnimationFrame(draw);
      return setTimeout(() => draw(Date.now()), 16);
    },
    prepareBattleAssets: () => loadPackage(BATTLE_PACKAGE),
    loadImage,
  });
  const resize = () => game.resize(viewport());
  let touch: { id?: number; x: number; y: number; slider?: ReturnType<BattleGame['volumeAt']>; lastX: number } | undefined;
  function point(eventTouch: Touch) {
    const x = eventTouch.clientX ?? eventTouch.pageX, y = eventTouch.clientY ?? eventTouch.pageY;
    return typeof x === 'number' && typeof y === 'number' ? { x, y } : undefined;
  }
  wx.onTouchStart(event => {
    const first = event.changedTouches[0];
    const p = first && point(first);
    if (status) return;
    if (!touch && p) {
      const slider = game.volumeAt(p.x, p.y);
      touch = { id: first.identifier, ...p, slider, lastX: p.x };
      if (slider) game.dragVolume(slider, p.x, false);
      else game.previewPress(p.x, p.y);
    }
  });
  wx.onTouchMove?.(event => {
    if (!touch) return;
    const move = event.changedTouches.find(t => t.identifier === touch?.id);
    const p = move && point(move);
    if (p && !touch.slider && Math.hypot(p.x - touch.x, p.y - touch.y) >= 15) game.releasePress();
    if (p && touch.slider) {
      touch.lastX = p.x;
      game.dragVolume(touch.slider, p.x, false);
    }
  });
  wx.onTouchEnd(event => {
    if (status) return;
    const end = event.changedTouches.find(t => touch && t.identifier === touch.id);
    if (!end || !touch) return;
    const p = point(end);
    game.releasePress();
    if (touch.slider) game.dragVolume(touch.slider, p?.x ?? touch.lastX, true);
    else if (p && Math.hypot(p.x - touch.x, p.y - touch.y) < 15) game.press(p.x, p.y);
    touch = undefined;
  });
  const finishDrag = () => {
    game.releasePress();
    if (touch?.slider) game.dragVolume(touch.slider, touch.lastX, true);
    touch = undefined;
  };
  wx.onTouchCancel?.(finishDrag);
  wx.onWindowResize?.(resize);
  let inForeground = true;
  let interrupted = false;
  const syncVisibility = () => game.setVisible(inForeground && !interrupted);
  wx.onHide(() => { inForeground = false; syncVisibility(); finishDrag(); });
  wx.onShow(() => { inForeground = true; syncVisibility(); resize(); });
  wx.onAudioInterruptionBegin?.(() => { interrupted = true; syncVisibility(); });
  wx.onAudioInterruptionEnd?.(() => { interrupted = false; syncVisibility(); });
  resize();
  const loadAudio = (path: string) => new Promise<void>(resolve => {
    const fs = wx.getFileSystemManager?.();
    // Audio is bundled in the main package. Where supported, also verify the packaged file exists.
    if (!fs) return resolve();
    const timer = setTimeout(resolve, 5000);
    fs.access({ path, success: () => { clearTimeout(timer); resolve(); },
      fail: () => { clearTimeout(timer); resolve(); } });
  });
  const loadAll = async () => {
    try {
      const onRetry = (error: unknown) => {
        console.warn('启动资源加载失败，自动重试', error);
        status = `网络不稳定，正在自动重试 ${Math.floor(progress * 100)}%`;
        drawStatus();
      };
      await preloadRuntime(loadImage, loadAudio, (done, total) => {
        progress = done / total * .99;
        status = `正在加载游戏资源 ${Math.floor(progress * 100)}%`;
        drawStatus();
      }, { prepareFirstMap: () => game.preloadFirstBackground(), retry: onRetry });
      await retryStartup(() => game.preloadBattleArt(), onRetry);
      await retryStartup(() => game.load(), onRetry);
      status = undefined;
    } catch (error) {
      console.error(error);
      status = '启动遇到问题，正在自动重试';
      drawStatus();
      setTimeout(() => void loadAll(), 5000);
    }
  };
  drawStatus();
  void loadAll();
}

boot();
