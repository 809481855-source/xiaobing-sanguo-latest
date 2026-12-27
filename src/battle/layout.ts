import { DESIGN, HUD_SPRITES } from './art.ts';
import type { Team } from './art.ts';
import { FIELD_ORDERS } from './combat/level.ts';
import type { ProgressionAction } from './combat/player-progression.ts';
import type { FieldOrder } from './combat/level.ts';
import type { StoryChapterId } from '../story/history.ts';
import type { HeroSprite } from './catalog.ts';

export type Point = { x: number; y: number };
export type Rect = Point & { w: number; h: number };
export type Insets = { top: number; right: number; bottom: number; left: number };
export type Viewport = { width: number; height: number; dpr: number; insets?: Insets; capsule?: Rect };
export type Screen = 'login' | 'menu' | 'heroes' | 'versus' | 'challenge' | 'portal' | 'story';
export type Phase = 'ready' | 'arranging' | 'running' | 'paused' | 'tactics' | 'won' | 'lost' | 'draw';
export type ScreenPhase = Phase | 'login' | 'menu' | 'heroes' | 'portal' | 'intro';
export const SLOT_ACTIONS = ['slot-1', 'slot-2', 'slot-3', 'slot-4', 'slot-5'] as const;
export type ToggleAudioAction = 'toggle-music' | 'toggle-effects';
export type VolumeAction = 'volume-music' | 'volume-effects';
export type OrderAction = `order-${FieldOrder}`;
export type Action = ProgressionAction | OrderAction | 'toggle-auto-battle' | 'enter' | 'mode-versus' | 'mode-challenge' | 'mode-story' | 'close-portal' | 'retry-portal' | 'back-modes' | 'start' | 'arrange' | 'confirm' | 'pause' | 'resume' | 'reset' | 'retry' |
  'story-random' | `story-visit:${StoryChapterId}` | 'mode-heroes' | 'close-heroes' | 'retry-hero-portraits' | `lineup:${HeroSprite}` | 'open-settings' | 'close-settings' | ToggleAudioAction | VolumeAction | typeof SLOT_ACTIONS[number];
export type Control = { action: Action; label: string; rect: Rect; pressed?: boolean; volume?: number; disabled?: boolean };
type LineupControls = { names: readonly string[]; selected?: number };
export const NO_INSETS: Insets = { top: 0, right: 0, bottom: 0, left: 0 };
export const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
export const contains = (r: Rect, p: Point) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

export function battleLayout(view: Viewport) {
  const { width, height } = view;
  const i = view.insets ?? NO_INSETS;
  const scale = Math.min(width / DESIGN.width, height / DESIGN.height);
  const field = {
    x: (width - DESIGN.width * scale) / 2,
    y: (height - DESIGN.height * scale) / 2,
    w: DESIGN.width * scale,
    h: DESIGN.height * scale,
  };
  const toScreen = (x: number, y: number): Point => ({ x: field.x + x * scale, y: field.y + y * scale });
  const toWorld = (x: number, y: number): Point => ({ x: (x - field.x) / scale, y: (y - field.y) / scale });
  const topEdge = toWorld(0, 0).y, bottomEdge = toWorld(0, height).y;
  const entryRenderY = (team: Team, y: number, startY: number, mergeY: number) => {
    // In tall viewports, extend the offscreen path to the actual viewport edge.
    const extra = team === 'ally' ? Math.max(0, bottomEdge - DESIGN.height) : Math.min(0, topEdge);
    return y + extra * clamp((y - mergeY) / (startY - mergeY), 0, 1);
  };
  const left = Math.max(i.left, field.x) + 12;
  const right = Math.min(width - i.right, field.x + field.w) - 12;
  const top = i.top + 8;
  const safeBottom = height - i.bottom - 10;
  const readyW = Math.min(278, right - left);
  const midX = clamp(width / 2, left + readyW / 2, right - readyW / 2);
  const readyY = clamp(toScreen(360, 759).y - 24, top, safeBottom - 76);
  const arrange = { x: midX - readyW / 2, y: readyY, w: (readyW - 8) * .44, h: 48 };
  const start = { x: arrange.x + arrange.w + 8, y: readyY, w: readyW - arrange.w - 8, h: 48 };
  const readyHint = { x: midX - 97, y: readyY + 52, w: 194, h: 21 };
  const pauseArt = HUD_SPRITES['pause-button'];
  const pauseFace = { ...toScreen(pauseArt.x, pauseArt.y), w: pauseArt.w * scale, h: pauseArt.h * scale };
  const hitW = Math.max(48, pauseFace.w), hitH = Math.max(48, pauseFace.h);
  const pause = {
    x: clamp(pauseFace.x + (pauseFace.w - hitW) / 2, i.left, width - i.right - hitW),
    y: clamp(pauseFace.y + (pauseFace.h - hitH) / 2, i.top, height - i.bottom - hitH),
    w: hitW, h: hitH,
  };
  if (view.capsule) {
    const padded = { x: view.capsule.x - 6, y: view.capsule.y - 6, w: view.capsule.w + 12, h: view.capsule.h + 12 };
    if (overlaps(pause, padded)) {
      const shift = padded.y + padded.h - pause.y;
      pause.y += shift;
      pauseFace.y += shift;
    }
  }

  const stage = { x: left, y: top, w: Math.min(156, Math.max(115, field.w * .46), right - left), h: 44 };
  if (view.capsule && overlaps(stage, view.capsule)) stage.y = view.capsule.y + view.capsule.h + 8;
  const panelW = Math.min(316, right - left);
  const panelMid = clamp(width / 2, left + panelW / 2, right - panelW / 2);
  const panel = { x: panelMid - panelW / 2, y: clamp(height / 2 - 118, top, safeBottom - 236), w: panelW, h: 236 };
  const panelButton = (y: number): Rect => ({ x: panel.x + 22, y: panel.y + y, w: panel.w - 44, h: 48 });
  const orderH = Math.min(286, safeBottom - top);
  const orderPanel = { x: panel.x, y: clamp((height - orderH) / 2, top, safeBottom - orderH), w: panel.w, h: orderH };
  const orderStride = Math.min(60, (orderH - 88) / 3);
  const boardW = Math.min(346, width - i.left - i.right - 24);
  const boardColumns = boardW >= 288 ? 5 : 3;
  const slotW = (boardW - 28 - (boardColumns - 1) * 5) / boardColumns;
  const slotH = 100;
  const boardH = boardColumns === 5 ? 255 : 360;
  const boardMid = clamp(width / 2, i.left + 12 + boardW / 2, width - i.right - 12 - boardW / 2);
  const board = {
    x: boardMid - boardW / 2,
    y: clamp((height - boardH) / 2, top, safeBottom - boardH),
    w: boardW, h: boardH,
  };
  if (view.capsule && overlaps(board, view.capsule)) {
    board.y = clamp(view.capsule.y + view.capsule.h + 8, top, safeBottom - boardH);
  }
  const lineupSlots = SLOT_ACTIONS.map((_, index) => {
    const row = Math.floor(index / boardColumns);
    const count = Math.min(boardColumns, SLOT_ACTIONS.length - row * boardColumns);
    const rowW = count * slotW + (count - 1) * 5;
    return {
      x: boardMid - rowW / 2 + (index % boardColumns) * (slotW + 5),
      y: board.y + 84 + row * (slotH + 5), w: slotW, h: slotH,
    };
  });
  const confirm = { x: board.x + 18, y: board.y + board.h - 60, w: board.w - 36, h: 48 };
  const hp = (team: Team): Rect => {
    const { x, y, w, h } = HUD_SPRITES[`cart-hp-${team}-base`];
    return { ...toScreen(x, y), w: w * scale, h: h * scale };
  };
  const ally = hp('ally');
  return {
    field, scale, toScreen, toWorld, entryRenderY, pauseFace, stage, panel, orderPanel, board, readyHint, enemy: hp('enemy'), ally,
    controls(phase: Phase, lineup?: LineupControls, canArrange = true): Control[] {
      switch (phase) {
        case 'ready': return [
          { action: 'start', label: '开始战斗', rect: canArrange ? start : { ...start, x: arrange.x, w: readyW } },
          ...(canArrange ? [{ action: 'arrange' as const, label: '调整阵容', rect: arrange }] : []),
          { action: 'back-modes', label: '返回主界面', rect: { x: left, y: Math.max(top, readyY - 58), w: 120, h: 48 } },
        ];
        case 'arranging': return [
          ...SLOT_ACTIONS.map((action, index) => ({
            action, rect: lineupSlots[index], pressed: lineup?.selected === index,
            label: lineup?.names[index] ? `${index + 1}号位 · ${lineup.names[index]}` : `${index + 1}号位`,
          })),
          { action: 'confirm', label: '完成布阵', rect: confirm },
        ];
        case 'tactics': return FIELD_ORDERS.map((order, index) => ({
          action: `order-${order.id}` as const, label: `${order.name} ? ${order.detail}`,
          rect: { x: orderPanel.x + 14, y: orderPanel.y + 72 + index * orderStride, w: orderPanel.w - 28, h: orderStride - 6 },
        }));
        case 'running': return [{ action: 'pause', label: '暂停战斗', rect: pause }];
        case 'paused': return [{ action: 'resume', label: '继续战斗', rect: panelButton(105) }, { action: 'reset', label: canArrange ? '回到布阵' : '返回备战', rect: panelButton(164) }];
        default: return [{ action: 'retry', label: '再战一局', rect: panelButton(105) }, { action: 'reset', label: canArrange ? '回到布阵' : '返回备战', rect: panelButton(164) }];
      }
    },
  };
}

export function backingSize(view: Viewport) {
  const ratio = Math.min(view.dpr || 1, 3, Math.sqrt(3_200_000 / (view.width * view.height)));
  return { w: Math.max(1, Math.round(view.width * ratio)), h: Math.max(1, Math.round(view.height * ratio)) };
}
