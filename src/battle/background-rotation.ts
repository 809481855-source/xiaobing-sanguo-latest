import { BATTLE_BACKGROUNDS, DEFAULT_BACKGROUND } from './background-catalog.ts';
import type { BattleBackground } from './background-catalog.ts';
import type { ImageLoader } from './image-loader.ts';

type Prepared = { ready: boolean; image?: CanvasImageSource; task?: Promise<void> };

/** Holds only the upcoming image. A draw never starts a download or changes the current map. */
export class BattleBackgrounds {
  private bag: BattleBackground[] = [];
  private last?: BattleBackground;
  private upcoming?: Prepared;

  private readonly loadImage: ImageLoader;
  private readonly maps: readonly BattleBackground[];
  private readonly random: () => number;

  constructor(loadImage: ImageLoader, maps: readonly BattleBackground[] = BATTLE_BACKGROUNDS, random = Math.random) {
    this.loadImage = loadImage;
    this.maps = maps;
    this.random = random;
  }

  get ready() { return this.upcoming?.ready ?? false; }

  private next() {
    if (!this.bag.length) {
      this.bag = [...this.maps];
      for (let i = this.bag.length - 1; i > 0; i--) {
        const j = Math.floor(this.random() * (i + 1));
        [this.bag[i], this.bag[j]] = [this.bag[j], this.bag[i]];
      }
      const first = this.bag.length - 1;
      if (first > 0 && this.bag[first] === this.last) [this.bag[first], this.bag[0]] = [this.bag[0], this.bag[first]];
    }
    return this.bag.pop()!;
  }

  /** Startup may not open on a solid color. Try at most two maps. */
  prepareFirst() { return this.prepare(true); }

  prepare(requireImage = false) {
    if (this.upcoming) return this.upcoming.task!;
    const chosen = this.next();
    const upcoming: Prepared = { ready: false };
    this.upcoming = upcoming;
    upcoming.task = (async () => {
      try { upcoming.image = await this.loadImage(chosen.path); }
      catch (error) {
        const fallback = chosen !== DEFAULT_BACKGROUND ? DEFAULT_BACKGROUND
          : requireImage ? this.bag[this.bag.length - 1] : undefined;
        if (fallback) {
          try {
            upcoming.image = await this.loadImage(fallback.path);
            this.last = fallback;
            this.bag = this.bag.filter(map => map !== fallback);
          } catch { /* Optional later maps can keep the previously drawn image. */ }
        }
        if (requireImage && !upcoming.image) throw new Error(`首张战斗底图加载失败: ${String(error)}`);
      }
      upcoming.ready = true;
    })().catch(error => {
      this.upcoming = undefined;
      throw error;
    });
    this.last = chosen;
    return upcoming.task;
  }

  peek() { return this.upcoming?.ready ? this.upcoming.image : undefined; }

  take() {
    const prepared = this.upcoming;
    if (!prepared?.ready) return;
    this.upcoming = undefined;
    return prepared.image;
  }
}
