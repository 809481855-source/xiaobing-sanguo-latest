const PACK_TIMEOUT_MS = 28_000;
const PARALLEL_PACKS = 4;
const MIRROR_DELAY_MS = 1200;
type PackIndex = Record<string, string>;

export function unpackWebPack(data: ArrayBuffer) {
  const size = new DataView(data).getUint32(0);
  const start = 4 + size;
  if (start > data.byteLength) throw new Error('Invalid web asset pack header');
  const index = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, size))) as
    Record<string, [number, number, string]>;
  const items = new Map<string, Blob>();
  for (const [path, [offset, length, type]] of Object.entries(index)) {
    if (!Number.isInteger(offset) || !Number.isInteger(length) || offset < 0 || length < 1 ||
        start + offset + length > data.byteLength || !['image/png', 'image/webp', 'image/jpeg', 'audio/wav'].includes(type)) {
      throw new Error(`Invalid web asset pack entry: ${path}`);
    }
    items.set(path, new Blob([new Uint8Array(data, start + offset, length)], { type }));
  }
  return items;
}

/** Public H5 packs are content-addressed, so the CDN branch cache cannot return a different version. */
export function publicPackMirror(location: Pick<Location, 'hostname' | 'pathname'> | null, index: PackIndex) {
  if (location?.hostname !== '809481855-source.github.io' ||
      !location.pathname.startsWith('/xiaobing-sanguo-latest/') ||
      !Object.values(index).every(file => /^battle-assets-[a-f0-9]{16}\.bin$/.test(file))) return undefined;
  return 'https://cdn.jsdelivr.net/gh/809481855-source/xiaobing-sanguo-latest@gh-pages/';
}

/** Prefer the origin on a warm cache; cancel the slower route as soon as one succeeds. */
export async function raceWebAsset<T>(file: string, read: (url: string, signal: AbortSignal) => Promise<T>,
  timeoutMs: number, mirror?: string, mirrorDelayMs = MIRROR_DELAY_MS): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let launchMirror: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`Web asset timed out: ${file}`)), timeoutMs);
    });
    const origin = read(file, controller.signal);
    const ready = mirror ? new Promise<T>((resolve, reject) => {
      let failures = 0;
      const fail = (error: unknown) => { if (++failures === 2) reject(error); };
      void origin.then(resolve, fail);
      launchMirror = setTimeout(() => { void read(mirror + file, controller.signal).then(resolve, fail); }, mirrorDelayMs);
    }) : origin;
    return await Promise.race([timeout, ready]);
  } finally {
    clearTimeout(timer);
    clearTimeout(launchMirror);
    controller.abort();
  }
}

export function createWebPackLoader(index: PackIndex,
  { request = fetch, mirror, mirrorDelayMs }: { request?: typeof fetch; mirror?: string; mirrorDelayMs?: number } = {}) {
  const pull = async (file: string) => {
    try {
      return await raceWebAsset(file, async (url, signal) => {
        const response = await request(url, { signal });
        if (!response.ok) throw new Error(`Web asset pack unavailable: ${file}`);
        return unpackWebPack(await response.arrayBuffer());
      }, PACK_TIMEOUT_MS, mirror, mirrorDelayMs);
    } catch {
      return undefined; // Fall back to the individual URLs, not another request for this pack.
    }
  };
  // Load packs on demand so the entry assets cannot be queued behind unrelated battle art.
  const pending = new Map<string, Promise<Awaited<ReturnType<typeof pull>>>>();
  const queue: (() => void)[] = [];
  let active = 0;
  const pump = () => { while (active < PARALLEL_PACKS && queue.length) queue.shift()!(); };
  const getPack = (file: string) => {
    let task = pending.get(file);
    if (!task) {
      task = new Promise(resolve => {
        queue.push(() => {
          active++;
          void pull(file).then(resolve, () => resolve(undefined)).finally(() => { active--; pump(); });
        });
        pump();
      });
      pending.set(file, task);
    }
    return task;
  };
  return async (path: string) => {
    const file = Object.prototype.hasOwnProperty.call(index, path) ? index[path] : undefined;
    if (!file) return undefined;
    const pack = await getPack(file);
    const blob = pack?.get(path);
    pack?.delete(path); // No second copy of bytes once the image/audio loader has taken ownership.
    return blob;
  };
}
