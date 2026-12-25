import type { ObserveCoin, VisibleCoin } from './coin-animation.ts';
import type { SoldierDeath } from './combat/model.ts';
import type { Rect } from './layout.ts';

const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
const fits = (box: Rect, view: Rect) => box.x >= view.x && box.x + box.w <= view.x + view.w
  && box.y >= view.y && box.y + box.h <= view.y + view.h;

/** Frame-local: one number per recorded award, not one number per sprite. */
export class CoinCaptions {
  private readonly awards = new Map<SoldierDeath, VisibleCoin[]>();

  readonly observe: ObserveCoin = (reward, coin) => {
    let coins = this.awards.get(reward);
    if (!coins) this.awards.set(reward, coins = []);
    coins.push(coin);
  };

  get active() { return this.awards.size > 0; }

  draw(ctx: CanvasRenderingContext2D, view: Rect, obstacles: readonly Rect[] = []) {
    if (!this.active) return;
    const occupied = [...obstacles];
    for (const coins of this.awards.values()) for (const coin of coins) {
      const half = coin.size * .43;
      occupied.push({ x: coin.x - half, y: coin.y - half, w: half * 2, h: half * 2 });
    }
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#f9d51c';
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    for (const [award, coins] of this.awards) {
      const text = `+${award.coins}`;
      // Try directly above a sprite first, keeping the same horizontal center.
      // A higher lane is preferable to covering another icon, caption or damage number.
      lanes: for (let lane = 0; lane < 3; lane++) for (const coin of coins) {
        const size = Math.round(coin.size * .5);
        const w = size * .68 * text.length + 2;
        const h = size + 2;
        const y = coin.y - coin.size * .55 - 3 - h / 2 - lane * (h + 2);
        const box = { x: coin.x - w / 2, y: y - h / 2, w, h };
        if (!fits(box, view) || occupied.some(other => overlaps(box, other))) continue;
        ctx.globalAlpha = coin.alpha;
        ctx.font = `bold ${size}px sans-serif`;
        ctx.strokeText(text, coin.x, y);
        ctx.fillText(text, coin.x, y);
        occupied.push(box);
        break lanes;
      }
    }
    ctx.restore();
  }
}
