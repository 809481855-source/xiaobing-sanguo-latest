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
  fill(ctx, f, 16, '#a8814a');
  fill(ctx, { x: f.x + 2, y: f.y + 2, w: f.w - 4, h: f.h - 4 }, 14, '#322628');
  button(ctx, back);
  text(ctx, '英雄图鉴', mid, f.y + bar * .67, clamp(bar * .57, 13, 24), '#ffe5b3', true);
  text(ctx, `出阵 ${collection.lineup.length}/${MAX_LINEUP_HEROES} · 局内仅从出阵英雄中召唤`, mid,
    f.y + bar * 1.52, clamp(f.w * .041, 10, 15), '#e6c6aa');
  for (const { hero, owned, selected, status, control: { rect: r } } of cards) {
    fill(ctx, r, 10, selected ? '#dbc184' : owned ? '#876748' : '#615360');
    fill(ctx, { x: r.x + 1, y: r.y + 1, w: r.w - 2, h: r.h - 2 }, 9,
      selected ? '#514131' : owned ? '#3e302e' : '#362e3a');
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
    const tx = stacked ? r.x + r.w / 2 : r.x + r.w * .39;
    const align = stacked ? 'center' : 'left';
    const nameSize = clamp(Math.min(r.h * (stacked ? .16 : .26), r.w * (stacked ? .15 : .112)), 9, 19);
    const statusSize = clamp(Math.min(nameSize * .81, r.w * (stacked ? .125 : .070)), 8, 14);
    text(ctx, HERO_NAMES[hero], tx, r.y + r.h * (stacked ? .73 : .34), nameSize, owned ? '#fff2db' : '#d5c5db', true, align);
    text(ctx, owned ? status : '未拥有 · 剧情收服', tx, r.y + r.h * (stacked ? .89 : .68), statusSize,
      selected ? '#f8dc9b' : '#d6c1b1', false, align);
  }
  if (retry) button(ctx, retry);
  const note = message ?? (portraitStatus === 'loading' ? '正在读取头像…' : '点击已拥有英雄调整阵容');
  const noteEnd = retry?.rect.x ?? f.x + f.w;
  text(ctx, note, (f.x + noteEnd) / 2, f.y + f.h - footer / 2, clamp((noteEnd - f.x) * .052, 8, 14), '#efd5b7');
  ctx.restore();
}
