import type { Art } from './art.ts';
import { HERO_NAMES, HUD_SPRITES } from './catalog.ts';
import type { HudSprite } from './catalog.ts';
import { HERO_CARD_ACTIONS, HERO_QUALITY, HERO_REFRESH_COST, LORD_UPGRADE_COST } from './combat/player-progression.ts';
import type { PlayerProgression } from './combat/player-progression.ts';
import { HERO_ATTACK_CELL, HERO_ATTACK_DIRECTIONS, heroAtlasRenderScale, heroAttackAtlases } from './hero-attack-atlas.ts';
import { drawHeroPlaceholder, heroFrame } from './hero-sprite.ts';
import { drawAtlasCell } from './trimmed-atlas.ts';
import { text } from './hud.ts';
import { clamp, NO_INSETS } from './layout.ts';
import type { battleLayout, Control, Phase, Rect, Viewport } from './layout.ts';

const QUALITY = {
  green: { label: '绿色', rank: 0 }, blue: { label: '蓝色', rank: 1 },
  purple: { label: '紫色', rank: 2 }, orange: { label: '橙色', rank: 3 },
} as const;
const BUTTON_ART = [
  ['upgrade-lord-button', LORD_UPGRADE_COST], ['refresh-heroes-button', HERO_REFRESH_COST],
] as const;

// Apply one card zoom for all heroes, below the tallest crown's clearance.
export const CARD_PORTRAIT_SCALE = .8;
// Preserve the body scale when a transient fallback has a wider weapon.
// This borrows less than half of the 31 px gap between cards.
export const CARD_FALLBACK_SIDE_ALLOWANCE = 8;
const CARD_PORTRAIT_BASELINE = 156;
const FRONT_IDLE_Y = HERO_ATTACK_DIRECTIONS.indexOf('south') * HERO_ATTACK_CELL.h;

type ManagementLayout = ReturnType<typeof progressionLayout>;
export function progressionLayout(view: Viewport, layout: ReturnType<typeof battleLayout>, phase: Phase, p?: PlayerProgression) {
  if (!p || phase !== 'running') return undefined;
  const i = view.insets ?? NO_INSETS;
  const right = view.width - i.right, bottom = view.height - i.bottom;
  const mid = layout.toScreen(360, 0).x;
  const faces = BUTTON_ART.map(([key], idx): Rect => {
    const { x, y, w, h } = HUD_SPRITES[key];
    const pos = layout.toScreen(x, y);
    const lo = idx === 0 ? i.left : mid;
    const hi = idx === 0 ? mid : right;
    const s = Math.min(layout.scale, (hi - lo) / w, (bottom - i.top) / h);
    return { x: clamp(pos.x, lo, hi - w * s), y: clamp(pos.y, i.top, bottom - h * s), w: w * s, h: h * s };
  });
  const hit = (r: Rect): Rect => {
    const h = Math.min(bottom - i.top, Math.max(44, r.h));
    return { ...r, y: clamp(r.y + (r.h - h) / 2, i.top, bottom - h), h };
  };
  const buttons: Control[] = [
    { action: 'upgrade-lord', label: p.canUpgrade ? `升级主公 · ${LORD_UPGRADE_COST}金币 · 当前${p.lordLevel}级` : '主公已满级',
      rect: hit(faces[0]), disabled: !p.canUpgrade || p.coins < LORD_UPGRADE_COST },
    { action: 'refresh-heroes', label: p.canRefresh ? `刷新英雄 · ${HERO_REFRESH_COST}金币` : '没有可招募或升级的英雄',
      rect: hit(faces[1]), disabled: !p.canRefresh || p.coins < HERO_REFRESH_COST },
  ];

  const autoSize = Math.min(48, right - i.left, bottom - i.top);
  const autoControl: Control = { action: 'toggle-auto-battle', label: '\u81ea\u52a8\u6218\u6597',
    rect: { x: clamp(right - autoSize - 8, i.left, right - autoSize),
      y: clamp(faces[1].y - autoSize - 38 * layout.scale, i.top, bottom - autoSize), w: autoSize, h: autoSize } };

  const card = HUD_SPRITES['progression-card-green'];
  const prompt = HUD_SPRITES['progression-card-prompt'];
  const badge = HUD_SPRITES['progression-card-recommended'];
  const upgrade = HUD_SPRITES['progression-card-upgrade'];
  const n = p.cards.length;
  const stride = 189; // The three PSD card anchors are x=93, 282, 471.
  const packW = card.w + Math.max(0, n - 1) * stride;
  const pad = Math.max(card.x - badge.x, upgrade.x + upgrade.w - (282 + card.w));
  const rise = card.y - Math.min(badge.y, upgrade.y);
  const spanH = prompt.y + prompt.h - card.y + rise;
  const scale = Math.min(layout.scale, (right - i.left) / (packW + pad * 2), (bottom - i.top) / spanH);
  const half = (packW / 2 + pad) * scale;
  const cardsMid = clamp(layout.toScreen(card.x + stride + card.w / 2, 0).x, i.left + half, right - half);
  const cardsY = clamp(layout.toScreen(0, card.y).y, i.top + rise * scale, bottom - (spanH - rise) * scale);
  // Fill an opened slot first, then prefer higher quality and a higher target level.
  const score = (offer: PlayerProgression['cards'][number]) =>
    (offer.kind === 'recruit' ? 100 : 0) + QUALITY[HERO_QUALITY[offer.hero]].rank * 10 + offer.level;
  const recommended = p.cards.reduce((best, offer, idx) => best < 0 || score(offer) > score(p.cards[best]) ? idx : best, -1);
  const offerControls = p.cards.map(({ hero, kind, level }, idx): Control => ({
    action: HERO_CARD_ACTIONS[idx],
    label: `${idx === recommended ? '推荐：' : ''}${kind === 'recruit' ? '招募' : '升级'}${HERO_NAMES[hero]}，${QUALITY[HERO_QUALITY[hero]].label}品质，${level}级`,
    rect: { x: cardsMid - packW * scale / 2 + idx * stride * scale, y: cardsY, w: card.w * scale, h: card.h * scale },
  }));
  const promptRect = {
    x: cardsMid + (prompt.x - card.x - stride - card.w / 2) * scale,
    y: cardsY + (prompt.y - card.y) * scale, w: prompt.w * scale, h: prompt.h * scale,
  };
  return { controls: n ? offerControls : [...buttons, autoControl], buttons, faces, offerControls, autoControl, scale, promptRect, recommended };
}

function sprite(ctx: CanvasRenderingContext2D, art: Art, key: HudSprite, r: Rect) {
  const image = art.hud?.[key];
  if (image) ctx.drawImage(image, r.x, r.y, r.w, r.h);
}

/** Cream circular control matching the battle pause button, with a loop/A auto icon. */
export function drawAutoBattleButton(ctx: CanvasRenderingContext2D, r: Rect, enabled: boolean, time = 0) {
  const x = r.x + r.w / 2, y = r.y + r.h / 2, size = Math.min(r.w, r.h) * .7;
  const radius = size * .38;
  ctx.save();
  ctx.beginPath(); ctx.arc(x, y + size * .045, radius, 0, Math.PI * 2);
  ctx.fillStyle = '#70422c'; ctx.fill();
  ctx.beginPath(); ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fillStyle = enabled ? '#ffe1a0' : '#fff5dc'; ctx.fill();
  ctx.lineWidth = size * .045; ctx.strokeStyle = '#70422c'; ctx.stroke();
  ctx.beginPath(); ctx.arc(x, y, radius * .84, 0, Math.PI * 2);
  ctx.lineWidth = size * .025; ctx.strokeStyle = enabled ? '#d8943a' : '#ffffff'; ctx.stroke();
  // Rotate only the two-arrow loop; the button rim and text stay upright.
  ctx.save();
  const angle = enabled ? (time % 2.4) * Math.PI * 2 / 2.4 : 0;
  if (angle) { ctx.translate(x, y); ctx.rotate(angle); ctx.translate(-x, -y); }
  ctx.strokeStyle = '#805033'; ctx.fillStyle = '#805033';
  ctx.lineWidth = size * .045; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(x, y, size * .22, Math.PI * 1.08, Math.PI * 1.85);
  ctx.moveTo(x + size * .21, y + size * .06);
  ctx.arc(x, y, size * .22, Math.PI * .08, Math.PI * .85);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x + size * .22, y - size * .14); ctx.lineTo(x + size * .23, y - size * .01); ctx.lineTo(x + size * .10, y - size * .07); ctx.closePath();
  ctx.moveTo(x - size * .22, y + size * .14); ctx.lineTo(x - size * .23, y + size * .01); ctx.lineTo(x - size * .10, y + size * .07); ctx.closePath();
  ctx.fill();
  ctx.restore();
  text(ctx, 'A', x, y + size * .005, size * .25, '#805033', true);
  ctx.font = `bold ${size * .36}px sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round'; ctx.lineWidth = Math.max(2, size * .075);
  ctx.strokeStyle = '#000'; ctx.fillStyle = '#fff';
  const labelY = y + radius + size * .25;
  ctx.strokeText('\u81ea\u52a8', x, labelY);
  ctx.fillText('\u81ea\u52a8', x, labelY);
  ctx.restore();
}

/** Match the circular button face rather than tinting the larger touch target. */
export function drawAutoBattlePressFeedback(ctx: CanvasRenderingContext2D, r: Rect) {
  const size = Math.min(r.w, r.h) * .7;
  ctx.save();
  ctx.beginPath();
  ctx.arc(r.x + r.w / 2, r.y + r.h / 2, size * .38, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(47,25,13,.30)'; ctx.fill();
  ctx.lineWidth = Math.max(1, size * .06); ctx.strokeStyle = 'rgba(255,242,199,.95)'; ctx.stroke();
  ctx.restore();
}

export function drawProgressionHud(ctx: CanvasRenderingContext2D, art: Art, view: Viewport, p: PlayerProgression,
  layout: NonNullable<ManagementLayout>, autoBattle = false, time = 0) {
  ctx.save();
  for (const [idx, [key, cost]] of BUTTON_ART.entries()) {
    const r = layout.faces[idx];
    sprite(ctx, art, key, r);
    const s = r.w / HUD_SPRITES[key].w;
    // Use the PSD's existing price capsule; only its live text changes color.
    ctx.font = `bold ${29 * s}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const isUpgrade = key === 'upgrade-lord-button';
    const maxed = isUpgrade && !p.canUpgrade;
    ctx.fillStyle = !maxed && p.coins < cost ? '#ff3125' : '#fff';
    ctx.fillText(maxed ? '已满级' : `${p.coins}/${cost}`, r.x + 103 * s, r.y + 75 * s, 94 * s);
    if (isUpgrade && !maxed) {
      // Keep the original PSD title; use the free space on its right for the live level.
      ctx.font = `bold ${23 * s}px sans-serif`;
      ctx.fillStyle = '#215715';
      ctx.fillText(`${p.lordLevel}级`, r.x + 147 * s, r.y + 40 * s, 39 * s);
    }
  }
  if (!layout.offerControls.length) {
    drawAutoBattleButton(ctx, layout.autoControl.rect, autoBattle, time);
  }
  if (layout.offerControls.length) {
    sprite(ctx, art, 'progression-card-shade', { x: 0, y: 0, w: view.width, h: view.height });
    const s = layout.scale;
    for (const [idx, ctl] of layout.offerControls.entries()) {
      const offer = p.cards[idx];
      const r = ctl.rect;
      const x = r.x + r.w / 2;
      sprite(ctx, art, `progression-card-${HERO_QUALITY[offer.hero]}`, r);
      const atlas = art.heroAttacks?.[offer.hero];
      const baseline = r.y + CARD_PORTRAIT_BASELINE * s;
      // Do not fit each crown independently: preserve the same relative body scale as combat.
      if (atlas?.directions.south) {
        const { w, h, footX, footY } = HERO_ATTACK_CELL;
        const k = s * CARD_PORTRAIT_SCALE * heroAtlasRenderScale(offer.hero);
        drawAtlasCell(ctx, atlas.image, 0, FRONT_IDLE_Y, w, h, x - footX * k, baseline - footY * k, w * k, h * k);
      } else if (!heroAttackAtlases[offer.hero]) {
        // Story-only heroes have their own portraits and no standard attack atlas.
        const { image, footX, footY, scale, w, h } = heroFrame(art, offer.hero);
        const k = s * CARD_PORTRAIT_SCALE * scale;
        // Long weapons on legacy portraits may extend off center. Nudge the
        // portrait horizontally if needed, rather than shrinking its body.
        const inset = 2 * s;
        const minLeft = r.x + inset, maxLeft = r.x + r.w - inset - w * k;
        const centered = x - footX * k;
        const allowance = CARD_FALLBACK_SIDE_ALLOWANCE * s;
        const left = maxLeft >= minLeft ? clamp(centered, minLeft, maxLeft)
          : maxLeft + allowance >= minLeft - allowance ? clamp(centered, minLeft - allowance, maxLeft + allowance)
          : x - w * k / 2;
        if (image) ctx.drawImage(image, left, baseline - footY * k, w * k, h * k);
        else if (offer.hero === 'hero-scientist') {
          const size = Math.min(r.w * .6, footY * k);
          drawHeroPlaceholder(ctx, x, baseline - size * .5, size);
        }
      }
      text(ctx, HERO_NAMES[offer.hero], x, r.y + 187 * s, 28 * s, '#fff', true);
      text(ctx, offer.kind === 'recruit' ? '招募 · 1级' : `升级至 ${offer.level} 级`, x, r.y + 239 * s, 22 * s, '#fff', true);
      const card = HUD_SPRITES['progression-card-green'];
      if (idx === layout.recommended) {
        const badge = HUD_SPRITES['progression-card-recommended'];
        sprite(ctx, art, 'progression-card-recommended', { x: r.x + (badge.x - card.x) * s, y: r.y + (badge.y - card.y) * s, w: badge.w * s, h: badge.h * s });
      }
      if (offer.kind === 'upgrade') {
        const badge = HUD_SPRITES['progression-card-upgrade'];
        sprite(ctx, art, 'progression-card-upgrade', { x: r.x + (badge.x - 282) * s, y: r.y + (badge.y - card.y) * s, w: badge.w * s, h: badge.h * s });
      }
    }
    sprite(ctx, art, 'progression-card-prompt', layout.promptRect);
  }
  ctx.restore();
}
