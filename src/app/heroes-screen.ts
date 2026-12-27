import { ALL_HEROES, MAX_LINEUP_HEROES } from './hero-collection.ts';
import type { HeroCollection } from './hero-collection.ts';
import { HERO_NAMES, SPRITES } from '../battle/catalog.ts';
import type { HeroSprite } from '../battle/catalog.ts';
import { button, fill, text } from '../battle/hud.ts';
import { clamp, NO_INSETS } from '../battle/layout.ts';
import type { Control, Viewport } from '../battle/layout.ts';
import { drawHeroPlaceholder } from '../battle/hero-sprite.ts';
import { HERO_ATTACK_CELL, HERO_ATTACK_DIRECTIONS, heroAttackAtlases } from '../battle/hero-attack-atlas.ts';
import type { HeroAttackArt } from '../battle/hero-attack-atlas.ts';
import { drawAtlasCell } from '../battle/trimmed-atlas.ts';
import { drawModeBackground } from '../battle/login.ts';

export type HeroPortraits = Readonly<Partial<Record<HeroSprite, CanvasImageSource>>>;
type PortraitStatus = 'ready' | 'loading' | 'failed';

export function heroesLayout(view: Viewport, collection: HeroCollection, portraits: PortraitStatus) {
  const i = view.insets ?? NO_INSETS;
  const safeW = view.width - i.left - i.right, safeH = view.height - i.top - i.bottom;
  const margin = clamp(Math.min(safeW, safeH) * .04, 5, 16);
  const w = Math.max(1, Math.min(660, safeW - 2 * margin));
  const h = Math.max(1, Math.min(850, safeH - 2 * margin));
  const x = (view.width + i.left - i.right - w) / 2;
  const y = (view.height + i.top - i.bottom - h) / 2;
  const bar = clamp(h * .09, 25, 42);
  const footer = Math.min(52, h * .15);
  const columns = safeW >= 480 && safeH < 560 ? Math.ceil(ALL_HEROES.length / 2) : 2;
  const rows = Math.ceil(ALL_HEROES.length / columns);
  const gap = clamp(w * .018, 3, 8);
  const gridY = y + bar * 2;
  const cardW = Math.max(1, (w - (columns + 1) * gap) / columns);
  const cardH = Math.max(1, (h - 2 * bar - footer - rows * gap) / rows);
  const cards = ALL_HEROES.map((hero, index) => {
    const owned = collection.owns(hero), selected = collection.lineup.includes(hero);
    const status = !owned ? '未拥有' : selected ? '已拥有 · 出阵中' : '已拥有 · 未出阵';
    const rect = { x: x + gap + (index % columns) * (cardW + gap), y: gridY + Math.floor(index / columns) * (cardH + gap), w: cardW, h: cardH };
    const control: Control = {
      action: `lineup:${hero}`, label: `${HERO_NAMES[hero]}，${status}${owned ? '' : '，剧情收服'}`,
      rect, pressed: selected, disabled: !owned,
    };
    return { hero, owned, selected, status, control };
  });
  const back: Control = { action: 'close-heroes', label: '返回', rect: { x: x + gap, y: y + gap, w: Math.min(72, w * .24), h: bar } };
  const retry: Control | undefined = portraits === 'failed' ? { action: 'retry-hero-portraits', label: '重试头像',
    rect: { x: x + w - gap - Math.min(96, w * .30), y: y + h - footer + 3, w: Math.min(96, w * .30), h: footer - 9 } } : undefined;
  const controls = [back, ...cards.map(card => card.control), ...(retry ? [retry] : [])];
  return { frame: { x, y, w, h }, bar, footer, columns, cards, controls, back, retry };
}

export function drawHeroes(ctx: CanvasRenderingContext2D, view: Viewport, background: CanvasImageSource | undefined,
  portraits: HeroPortraits, collection: HeroCollection, portraitStatus: PortraitStatus, message: string | undefined,
  atlases: Readonly<Partial<Record<HeroSprite, HeroAttackArt>>> = {}) {
  const layout = heroesLayout(view, collection, portraitStatus);
  const { frame: f, bar, footer, cards, back, retry, columns } = layout;
  const mid = f.x + f.w / 2;
  drawModeBackground(ctx, view, background);
  ctx.save();
  // The approved wood treatment is painted around the existing live controls.
  // Thin warm borders keep the original colour palette without a heavy 3-D frame.
  fill(ctx, f, 15, '#d59b54');
  fill(ctx, { x: f.x + 2, y: f.y + 2, w: f.w - 4, h: f.h - 4 }, 13, '#713b29');
  // Sparse, low-contrast grain adds a wooden feel without the bulky bevels.
  ctx.strokeStyle = 'rgba(255, 213, 158, .07)';
  ctx.lineWidth = 1;
  for (let y = f.y + 20; y < f.y + f.h - 10; y += 36) {
    ctx.beginPath();
    ctx.moveTo(f.x + 8, y);
    ctx.bezierCurveTo(f.x + f.w * .3, y - 3, f.x + f.w * .65, y + 3, f.x + f.w - 8, y);
    ctx.stroke();
  }
  fill(ctx, { x: f.x + f.w * .23, y: f.y + bar * .12, w: f.w * .54, h: bar * .82 }, 10, '#bd7940');
  fill(ctx, { x: f.x + f.w * .23 + 1, y: f.y + bar * .12 + 1, w: f.w * .54 - 2, h: bar * .82 - 2 }, 9, '#643322');
  button(ctx, back);
  text(ctx, '英雄图鉴', mid, f.y + bar * .53, clamp(bar * .57, 13, 24), '#ffe7b7', true);
  const subtitle = { x: f.x + f.w * .06, y: f.y + bar * 1.12, w: f.w * .88, h: bar * .66 };
  fill(ctx, subtitle, 9, '#92542f');
  fill(ctx, { x: subtitle.x + 1, y: subtitle.y + 1, w: subtitle.w - 2, h: subtitle.h - 2 }, 8, '#713b29');
  text(ctx, `出阵 ${collection.lineup.length}/${MAX_LINEUP_HEROES} · 局内仅从出阵英雄中召唤`, mid, f.y + bar * 1.45, clamp(f.w * .037, 9, 14), '#f5d8a7');
  for (const { hero, owned, selected, status, control: { rect: r } } of cards) {
    fill(ctx, r, 10, selected ? '#edb95f' : owned ? '#cc9b67' : '#a98d9d');
    fill(ctx, { x: r.x + 1, y: r.y + 1, w: r.w - 2, h: r.h - 2 }, 9,
      owned ? '#f8d398' : '#775e6d');
    const stacked = columns > 2;
    const portraitW = stacked ? r.w : r.w * .38;
    const portraitH = stacked ? r.h * .62 : r.h;
    const ix = r.x + portraitW / 2, iy = r.y + portraitH / 2;
    const image = portraits[hero];
    ctx.globalAlpha = owned ? 1 : .48;
    const atlas = atlases[hero];
    if (atlas?.directions.south) {
      const { w, h } = HERO_ATTACK_CELL;
      const k = Math.min(portraitW * 2.2 / w, portraitH * .98 / h);
      drawAtlasCell(ctx, atlas.image, 0, HERO_ATTACK_DIRECTIONS.indexOf('south') * h, w, h, ix - w * k / 2, iy - h * k / 2, w * k, h * k);
    } else if (image && !heroAttackAtlases[hero]) {
      const { w, h } = SPRITES[hero];
      const k = Math.min(portraitW * .84 / w, portraitH * .88 / h);
      ctx.drawImage(image, ix - w * k / 2, iy - h * k / 2, w * k, h * k);
    } else drawHeroPlaceholder(ctx, ix, iy, Math.min(portraitW, portraitH) * .77);
    ctx.globalAlpha = 1;
    if (selected || !owned) {
      const badgeSize = Math.min(19, r.w * .14, r.h * .25);
      const badge = { x: r.x + r.w - badgeSize - 3, y: r.y + 3, w: badgeSize, h: badgeSize };
      fill(ctx, badge, 5, selected ? '#dc9b3c' : '#9c8391');
      text(ctx, selected ? '★' : '锁', badge.x + badge.w / 2, badge.y + badge.h / 2,
        Math.max(8, badgeSize * .7), '#fff7ea', true);
    }
    const tx = stacked ? r.x + r.w / 2 : r.x + r.w * .39;
    const align = stacked ? 'center' : 'left';
    const nameSize = clamp(Math.min(r.h * (stacked ? .16 : .26), r.w * (stacked ? .15 : .112)), 9, 19);
    const statusSize = clamp(Math.min(nameSize * .81, r.w * (stacked ? .125 : .070)), 8, 14);
    text(ctx, HERO_NAMES[hero], tx, r.y + r.h * (stacked ? .73 : .34), nameSize, owned ? '#5d301f' : '#f0dfe5', true, align);
    text(ctx, owned ? status : '未拥有 · 剧情收服', tx, r.y + r.h * (stacked ? .89 : .68), statusSize,
      owned ? '#754529' : '#ead7de', false, align);
  }
  if (retry) button(ctx, retry);
  const note = message ?? (portraitStatus === 'loading' ? '正在读取头像…' : '点击已拥有英雄调整阵容');
  const noteEnd = retry?.rect.x ?? f.x + f.w;
  text(ctx, note, (f.x + noteEnd) / 2, f.y + f.h - footer / 2, clamp((noteEnd - f.x) * .052, 8, 14), '#f3d4a8');
  ctx.restore();
}
