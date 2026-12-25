import { LOGIN_PSD_BUTTONS, loginArtworkRect } from './login.ts';
import { clampVolume } from './audio/settings.ts';
import type { AudioSettings } from './audio/settings.ts';
import { button, fill, modal, text } from './hud.ts';
import { clamp, NO_INSETS } from './layout.ts';
import type { Action, Control, Rect, Viewport, VolumeAction } from './layout.ts';

const TRACK_INSET = 8;
const ROWS = [
  { channel: 'music', label: '背景音乐', toggle: 'toggle-music', slider: 'volume-music' },
  { channel: 'effects', label: '音效', toggle: 'toggle-effects', slider: 'volume-effects' },
] as const;

export const toggleChannel = (action: Action) => ROWS.find(row => action === row.toggle)?.channel;
export const volumeChannel = (action: Action) => ROWS.find(row => action === row.slider)?.channel;
export const isVolumeAction = (action: Action): action is VolumeAction => volumeChannel(action) !== undefined;

export function volumeFromX(rect: Rect, x: number) {
  return clampVolume(100 * (x - rect.x - TRACK_INSET) / Math.max(1, rect.w - TRACK_INSET * 2));
}

type SettingsRow = { label: string; y: number; toggle: Control; slider: Control };

export function loginLayout(view: Viewport, settings?: AudioSettings, open = false) {
  const { width, height } = view;
  const inset = view.insets ?? NO_INSETS;
  const left = inset.left + 14, right = width - inset.right - 14;
  const usableWidth = Math.max(1, right - left);
  const mid = (left + right) / 2;
  const startRect = loginArtworkRect(view, LOGIN_PSD_BUTTONS.enter);
  const settingsArt = loginArtworkRect(view, LOGIN_PSD_BUTTONS.settings);
  // A 44px minimum touch target improves phone usability without changing the artwork.
  const touchW = Math.max(44, settingsArt.w), touchH = Math.max(44, settingsArt.h);
  const settingsRect = { x: settingsArt.x + (settingsArt.w - touchW) / 2,
    y: settingsArt.y + (settingsArt.h - touchH) / 2, w: touchW, h: touchH };
  const controls: Control[] = [{ action: 'enter', label: '开始游戏', rect: startRect }];
  if (settings) controls.push({ action: 'open-settings', label: '游戏设置', rect: settingsRect });
  const panelW = Math.min(330, usableWidth);
  const panelH = 330;
  const panel: Rect = { x: mid - panelW / 2, y: clamp((height - panelH) / 2, inset.top + 8, height - inset.bottom - panelH - 8), w: panelW, h: panelH };
  const rows: SettingsRow[] = [];
  if (settings && open) {
    controls.length = 0;
    ROWS.forEach(({ channel, label, toggle, slider }, i) => {
      const y = panel.y + 68 + i * 90;
      const state = settings[channel];
      const sw: Control = { action: toggle, label, pressed: state.enabled,
        rect: { x: panel.x + panel.w - 83, y, w: 64, h: 44 } };
      const volume: Control = { action: slider, label: `${label}音量`, volume: state.volume,
        rect: { x: panel.x + 18, y: y + 44, w: Math.max(24, panel.w - 82), h: 44 } };
      rows.push({ label, y, toggle: sw, slider: volume });
      controls.push(sw, volume);
    });
    controls.push({ action: 'close-settings', label: '完成', rect: { x: panel.x + 20, y: panel.y + 267, w: panel.w - 40, h: 48 } });
  }
  return { controls, panel, rows, open: !!settings && open };
}

export function drawLoginControls(ctx: CanvasRenderingContext2D, view: Viewport, layout: ReturnType<typeof loginLayout>, artworkAvailable = true) {
  if (!layout.open) {
    if (!artworkAvailable) for (const ctl of layout.controls) button(ctx, ctl);
    return;
  }
  const r = layout.panel;
  modal(ctx, view, r);
  text(ctx, '游戏设置', r.x + r.w / 2, r.y + 32, 23, '#603721', true);
  text(ctx, '分别调整背景音乐和音效', r.x + r.w / 2, r.y + 55, 12, '#795035');
  for (const { label, y, slider, toggle } of layout.rows) {
    text(ctx, label, r.x + 20, y + 20, 16, '#603721', true, 'left');
    button(ctx, { ...toggle, label: toggle.pressed ? '开启' : '关闭' });
    const ratio = (slider.volume ?? 0) / 100;
    const left = slider.rect.x + TRACK_INSET;
    const w = slider.rect.w - 2 * TRACK_INSET;
    const centerY = slider.rect.y + slider.rect.h / 2;
    fill(ctx, { x: left, y: centerY - 4, w, h: 8 }, 4, '#b88c69');
    if (ratio > 0) fill(ctx, { x: left, y: centerY - 4, w: w * ratio, h: 8 }, 4, toggle.pressed ? '#c57838' : '#a58063');
    ctx.beginPath();
    ctx.arc(left + w * ratio, centerY, 8, 0, 2 * Math.PI);
    ctx.fillStyle = toggle.pressed ? '#ffe0a0' : '#edcfaa';
    ctx.fill();
    ctx.strokeStyle = '#6e472d';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    text(ctx, `${slider.volume ?? 0}%`, r.x + r.w - 36, centerY, 13, '#603721', true);
  }
  const close = layout.controls[layout.controls.length - 1];
  if (close) button(ctx, close);
}
