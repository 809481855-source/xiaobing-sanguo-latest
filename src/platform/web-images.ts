import { BATTLE_BACKGROUNDS } from '../battle/background-catalog.ts';
import { audioBank, audioPath } from '../resources.ts';
import { readGameWav } from './game-wav.ts';
import { createWebPackLoader, publicPackMirror, raceWebAsset } from './web-packs.ts';
﻿import variants from '../../web/optimized/manifest.json' with { type: 'json' };

function readImage(path: string, lowPriority = false, signal?: AbortSignal): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.decoding = 'async';
    if (lowPriority) image.fetchPriority = 'low';
    // Some WebViews defer decode() for offscreen images. onload is enough for drawImage
    // and lets the next request start even before the image is painted to canvas.
    const cleanup = () => {
      clearTimeout(timeout);
      signal?.removeEventListener('abort', cancel);
      image.onload = null;
      image.onerror = null;
    };
    const cancel = () => {
      cleanup();
      image.removeAttribute('src');
      reject(new Error(`Image timed out or canceled: ${path.slice(0, 160)}`));
    };
    const timeout = setTimeout(cancel, 20000);
    signal?.addEventListener('abort', cancel, { once: true });
    image.onload = () => { cleanup(); resolve(image); };
    image.onerror = () => { cleanup(); reject(new Error(`Unable to load ${path.slice(0, 160)}`)); };
    image.src = path;
  });
}

const audioSamples = new Map(Object.entries(audioBank).map(([key, value]) => [audioPath(key as keyof typeof audioBank), value.samples]));

export function webResources(doc: Document) {
  // A standalone preview embeds each asset separately; don't parse a multi-megabyte JSON map on the first frame.
  const embedded = new Map(Array.from(doc.querySelectorAll<HTMLScriptElement>('script[data-battle-resource]'),
    node => [node.dataset.battleResource!, node] as const));
  const packed = doc.querySelector('#startup-asset-packs')?.textContent;
  const mirror = doc.querySelector<HTMLMetaElement>('meta[name="battle-assets-mirror"]')?.content;
  const packIndex = packed ? JSON.parse(packed) : {};
  const loadPacked = createWebPackLoader(packIndex, { mirror: mirror ?? publicPackMirror(doc.location, packIndex) });
  return {
    offline: embedded.size !== 0,
    async loadAudio(path: string, prepare: (path: string, pcm: DataView) => void) {
      const samples = audioSamples.get(path);
      if (!samples) return;
      const read = async (url: string, signal?: AbortSignal) => {
        const response = await fetch(url, { signal });
        if (!response.ok) throw new Error(`Audio unavailable: ${path} (${response.status})`);
        return readGameWav(await response.arrayBuffer(), samples);
      };
      try {
        if (embedded.size) {
          const url = embedded.get(path)?.textContent;
          if (url) prepare(path, await read(url));
          return;
        }
        const blob = await loadPacked(path);
        let pcm: DataView | undefined;
        if (blob?.type === 'audio/wav') {
          try { pcm = readGameWav(await blob.arrayBuffer(), samples); }
          catch { /* Try the individual asset. */ }
        }
        pcm ??= await raceWebAsset(path, read, 12_000, mirror);
        prepare(path, pcm);
      } catch (error) { console.warn(`Audio load failed: ${path}`, error); throw error; }
    },
    async loadImage(path: string): Promise<HTMLImageElement> {
      if (embedded.size) {
        if (!embedded.has(path)) throw new Error(`Resource not included in the offline game: ${path}`);
        return readImage(embedded.get(path)!.textContent!);
      }
      if (mirror && BATTLE_BACKGROUNDS.some(map => map.path === path)) {
        return raceWebAsset(path, (url, signal) => readImage(url, false, signal), 22_000, mirror);
      }
      const lowPriority = path.startsWith('assets/battle/hero-attacks/') ||
        path.startsWith('assets/battle/troop-attacks/') ||
        /^assets\/battle\/atlases\/(?:hero|troop)-attacks-/.test(path);
      const blob = await loadPacked(path);
      if (blob?.type.startsWith('image/')) {
        const url = URL.createObjectURL(blob);
        try { return await readImage(url); }
        catch { /* Recover through the regular URL (or PNG on older WebViews). */ }
        finally { URL.revokeObjectURL(url); }
      }
      const variant = (variants as Partial<Record<string, { file: string }>>)[path];
      if (variant) {
        try { return await raceWebAsset(`optimized/${variant.file}`, (url, signal) => readImage(url, lowPriority, signal), 22_000, mirror); }
        catch { /* Older WebViews or a missing variant can use the original PNG. */ }
      }
      return raceWebAsset(path, (url, signal) => readImage(url, lowPriority, signal), 22_000, mirror);
    },
  };
}
