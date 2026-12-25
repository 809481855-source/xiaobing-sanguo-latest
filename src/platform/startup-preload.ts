import { LOGIN_IMAGES, RUNTIME_RESOURCES } from '../resources.ts';
import type { ImageLoader } from '../battle/image-loader.ts';

// Map rotation owns the first image and keeps it for the first battle.
const STARTUP_RESOURCES = RUNTIME_RESOURCES.filter(item => item.group !== 'battle-backgrounds' && item.group !== 'story');

type StartupOptions = { prepareFirstMap?: () => Promise<void>; prioritizeEntry?: boolean; parallel?: number;
  retry?: (error: unknown, attempt: number) => void; retryDelay?: (attempt: number) => Promise<void>; excludeAudio?: boolean };

/** Load only the login artwork before exposing Web entry. */
export async function preloadWebEntry(loadImage: ImageLoader, progress: (done: number, total: number) => void) {
  let done = 0;
  progress(0, LOGIN_IMAGES.length);
  await Promise.all(LOGIN_IMAGES.map(async path => {
    await loadImage(path);
    progress(++done, LOGIN_IMAGES.length);
  }));
}

/** Reuse one in-flight battle preparation and allow a later retry after failure. */
export function createBattlePreloader(start: () => Promise<void>) {
  let pending: Promise<void> | undefined;
  return () => {
    if (!pending) pending = Promise.resolve().then(start).catch(error => { pending = undefined; throw error; });
    return pending;
  };
}

/** Start optional web audio independently so a slow sound download cannot block gameplay. */
export async function preloadWebAudio(loadAudio: (path: string) => Promise<void>) {
  const audio = RUNTIME_RESOURCES.filter(item => item.group === 'audio');
  await Promise.allSettled(audio.map(async item => {
    try { await loadAudio(item.path); }
    catch (error) {
      console.warn('?????????????', item.path, error);
      await loadAudio(item.path);
    }
  }));
}

/** Retry failed work without discarding completed resources. */
export async function retryStartup<T>(task: () => Promise<T>, onRetry: (error: unknown, attempt: number) => void,
  delay: (attempt: number) => Promise<void> = attempt => new Promise(resolve => setTimeout(resolve, Math.min(1000 * 2 ** Math.min(attempt - 1, 4), 15000)))): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try { return await task(); }
    catch (error) { onRetry(error, attempt); await delay(attempt); }
  }
}
type StartupTask = { stage: 'login' | 'battle' | 'map'; load: () => Promise<unknown> };

/** Wait for shared runtime assets and, when supplied, a prepared first map. Story assets are scoped to mode entry. */
export async function preloadRuntime(loadImage: ImageLoader, loadAudio: (path: string) => Promise<void>,
  progress: (done: number, total: number, waitingFor: StartupTask['stage'] | undefined) => void,
  { prepareFirstMap, prioritizeEntry, parallel = 4, retry, retryDelay, excludeAudio = false }: StartupOptions = {}) {
  const items: StartupTask[] = STARTUP_RESOURCES.filter(item => !excludeAudio || item.group !== 'audio').map(item => ({
    stage: item.group === 'login' ? 'login' : 'battle',
    load: () => item.mime.startsWith('image/') ? loadImage(item.path) : loadAudio(item.path),
  }));
  const map = prepareFirstMap && { stage: 'map' as const, load: prepareFirstMap };
  const tasks = prioritizeEntry ? [
    ...items.filter(item => item.stage === 'login'), ...(map ? [map] : []),
    ...items.filter(item => item.stage === 'battle'),
  ] : items;
  const trailingMap = !prioritizeEntry && map;
  const remaining = new Set(trailingMap ? [...tasks, trailingMap] : tasks);
  const total = remaining.size;
  let next = 0, done = 0;
  const report = () => progress(done, total, remaining.values().next().value?.stage);
  const finish = async (item: StartupTask) => {
    if (retry) await retryStartup(item.load, retry, retryDelay);
    else await item.load();
    remaining.delete(item);
    done++;
    report();
  };
  let failed = false;
  report();
  const worker = async () => {
    while (next < tasks.length && !failed) {
      try { await finish(tasks[next++]); }
      catch (error) {
        failed = true;
        throw new Error(`资源加载失败，请检查网络后重试: ${String(error)}`);
      }
    }
  };
  const workers = Array.from({ length: Math.min(parallel, tasks.length) }, worker);
  try { await Promise.all(workers); }
  catch (error) {
    // Leave the queue reusable when the native client retries in place.
    await Promise.allSettled(workers);
    throw error;
  }
  if (trailingMap) await finish(trailingMap);
}

/** Fit the 720x1600 startup stage without stretching, matching the Web loading screen. */
export function startupStageLayout(width: number, height: number) {
  const scale = Math.min(width / 720, height / 1600);
  return { x: (width - 720 * scale) / 2, y: (height - 1600 * scale) / 2,
    w: 720 * scale, h: 1600 * scale, scale };
}
export function startupProgressLayout(width: number, height: number) {
  const { x, y, scale } = startupStageLayout(width, height);
  return { x: x + 72 * scale, y: y + 1440 * scale, w: 576 * scale, h: 16 * scale,
    labelX: x + 360 * scale, labelY: y + 1412 * scale, font: 28 * scale };
}
