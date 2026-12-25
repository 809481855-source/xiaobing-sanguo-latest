export type ImageLoader = (path: string) => Promise<CanvasImageSource>;

/** One queue for all atlases and UI images. Successful loads are reused on retries and mode switches. */
export function createImageLoader(load: ImageLoader, parallel = 4): ImageLoader {
  const cached = new Map<string, Promise<CanvasImageSource>>();
  const pending: (() => void)[] = [];
  let active = 0;
  const pump = () => {
    while (active < parallel && pending.length) pending.shift()!();
  };
  return path => {
    const previous = cached.get(path);
    if (previous) return previous;
    const image = new Promise<CanvasImageSource>((resolve, reject) => {
      pending.push(() => {
        active++;
        void Promise.resolve().then(() => load(path)).then(resolve, error => {
          cached.delete(path);
          reject(error);
        }).finally(() => { active--; pump(); });
      });
    });
    cached.set(path, image);
    pump();
    return image;
  };
}
