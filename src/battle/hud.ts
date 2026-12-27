import { trailingTroopHp } from './combat/damage.ts';
import { heroFrame } from './hero-sprite.ts';
import { HERO_BODY_HEIGHT, HERO_ATTACK_CELL, HERO_ATTACK_DIRECTIONS, heroAtlasRenderScale, heroAttackAtlases } from './hero-attack-atlas.ts';
import { drawAtlasCell } from './trimmed-atlas.ts';
import { drawCartHealth } from './battle-ui.ts';
import { HERO_NAMES } from './art.ts';
import type { Art } from './art.ts';
import { TROOP_NAMES } from './combat/config.ts';
import type { SoldierSpawn } from './combat/simulation.ts';
import { FIELD_ORDERS } from './combat/level.ts';
import type { battleLayout, Control, Point, Rect, Viewport } from './layout.ts';
import type { BattleState } from './state.ts';

function round(ctx: CanvasRenderingContext2D, r: Rect, radius: number) {
  const { x, y, w, h } = r;
  const d = Math.min(radius, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + d, y);
  ctx.arcTo(x + w, y, x + w, y + h, d);
  ctx.arcTo(x + w, y + h, x, y + h, d);
  ctx.arcTo(x, y + h, x, y, d);
  ctx.arcTo(x, y, x + w, y, d);
  ctx.closePath();
}
export function fill(ctx: CanvasRenderingContext2D, r: Rect, radius: number, color: string | CanvasGradient) {
  round(ctx, r, radius);
  ctx.fillStyle = color;
  ctx.fill();
}
export function border(ctx: CanvasRenderingContext2D, r: Rect, radius: number, color: string, lineWidth = 1) {
  round(ctx, r, radius);
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.stroke();
}
export function text(ctx: CanvasRenderingContext2D, label: string, x: number, y: number, size: number, color: string, bold = false, align: CanvasTextAlign = 'center') {
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.font = `${bold ? 'bold ' : ''}${size}px sans-serif`;
  ctx.fillText(label, x, y);
}
export function button(ctx: CanvasRenderingContext2D, ctl: Control) {
  const { rect: r, label, action } = ctl;
  const secondary = action === 'back-modes' || action === 'close-portal' || action === 'close-heroes' || action === 'close-settings' ||
    action === 'reset' || action === 'pause' || action === 'arrange' || action === 'open-settings' ||
    ((action === 'toggle-music' || action === 'toggle-effects') && !ctl.pressed);
  const face = { ...r, h: r.h - 4 };
  fill(ctx, { ...face, y: face.y + 4 }, 11, '#7d3d25');
  const tint = ctx.createLinearGradient(r.x, r.y, r.x, r.y + r.h);
  tint.addColorStop(0, secondary ? '#fff1cc' : '#ffe099');
  tint.addColorStop(1, secondary ? '#efc38c' : '#f9a94e');
  fill(ctx, face, 11, tint);
  border(ctx, face, 11, '#694029', 2);
  border(ctx, { x: r.x + 4, y: r.y + 3, w: r.w - 8, h: r.h - 11 }, 8, '#fff2c0');
  if (action === 'pause') {
    const x = r.x + r.w / 2, y = r.y + 13;
    fill(ctx, { x: x - 7, y, w: 5, h: 18 }, 2, '#64402a');
    fill(ctx, { x: x + 2, y, w: 5, h: 18 }, 2, '#64402a');

  } else {
    // The same button is used in full-size dialogs and compact headers.
    // Fit its label to the actual face rather than assuming a 48px-high control.
    const fontSize = Math.max(8, Math.min(17, face.h * .52, Math.max(1, r.w - 14) / Math.max(1, Array.from(label).length) * 1.04));
    text(ctx, label, r.x + r.w / 2, face.y + face.h / 2, fontSize, '#603721', true);
  }
}
const seconds = (elapsed: number) => `${Math.floor(elapsed / 60).toString().padStart(2, '0')}:${(Math.floor(elapsed) % 60).toString().padStart(2, '0')}`;

export function drawBattleCountdown(ctx: CanvasRenderingContext2D, { x, y }: Point, scale: number, remaining: number) {
  const label = seconds(Math.ceil(Math.max(0, remaining))), size = 32 * scale;
  ctx.save();
  ctx.font = `bold ${size}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 6 * scale;
  ctx.strokeStyle = '#422819';
  ctx.strokeText(label, x, y);
  ctx.fillStyle = '#fff';
  ctx.fillText(label, x, y);
  ctx.restore();
}

export function modal(ctx: CanvasRenderingContext2D, view: Viewport, r: Rect) {
  ctx.fillStyle = 'rgba(44, 27, 21, .55)';
  ctx.fillRect(0, 0, view.width, view.height);
  fill(ctx, { ...r, y: r.y + 6 }, 17, '#603a27');
  fill(ctx, r, 17, '#ffe9bf');
  border(ctx, r, 17, '#673d26', 3);
  border(ctx, { x: r.x + 7, y: r.y + 7, w: r.w - 14, h: r.h - 14 }, 12, '#dda46c');
}

function generalCard(ctx: CanvasRenderingContext2D, art: Art, ctl: Control, unit: SoldierSpawn, index: number) {
  const { rect: r, pressed } = ctl;
  const x = r.x + r.w / 2;
  fill(ctx, r, 9, pressed ? '#f0efb9' : '#fff3d4');
  border(ctx, r, 9, pressed ? '#73883a' : '#d0925c', pressed ? 3 : 1.5);
  const mark = { x: x - 16, y: r.y + 5, w: 32, h: 16 };
  fill(ctx, mark, 6, pressed ? '#61762d' : '#805337');
  text(ctx, pressed ? '已选' : `${index + 1}号位`, x, mark.y + 8, 10, '#fff5d7', true);
  if (unit.hero) {
    const atlas = art.heroAttacks?.[unit.hero];
    if (atlas?.directions.south) {
      const { w, h, footX, footY } = HERO_ATTACK_CELL;
      const scale = heroAtlasRenderScale(unit.hero) * (32 / HERO_BODY_HEIGHT);
      drawAtlasCell(ctx, atlas.image, 0, HERO_ATTACK_DIRECTIONS.indexOf('south') * h, w, h,
        x - footX * scale, r.y + 65 - footY * scale, w * scale, h * scale);
    } else if (!heroAttackAtlases[unit.hero]) {
      const { image, w, h, footX, footY, scale: bodyScale } = heroFrame(art, unit.hero);
      const scale = bodyScale * (32 / HERO_BODY_HEIGHT);
      if (image) ctx.drawImage(image, x - footX * scale, r.y + 65 - footY * scale, w * scale, h * scale);
    }
  }
  const troop = TROOP_NAMES[unit.troop];
  text(ctx, unit.hero ? HERO_NAMES[unit.hero] : troop, x, r.y + 75, 12, '#603721', true);
  const role = { cavalry: '骑兵·快攻', archer: '弓兵·远程', lancer: '枪兵·长距', guard: '步兵·耐打' }[unit.troop];
  text(ctx, role, x, r.y + 90, 9, '#78543b');
}

function levelHud(ctx: CanvasRenderingContext2D, layout: ReturnType<typeof battleLayout>, state: BattleState) {
  const level = state.level;
  if (!level || state.phase === 'arranging' || state.combat.result) return;
  if (state.phase === 'ready') {
    const r = layout.readyHint;
    fill(ctx, r, 8, '#69432c');
    text(ctx, '首关目标：击毁敌方战车', r.x + r.w / 2, r.y + r.h / 2, 12, '#fff0bd', true);
    return;
  }
  const combat = state.combat;
  const r = layout.stage, { elapsed } = state;
  const center = r.x + r.w / 2;
  const time = seconds(Math.ceil(Math.max(0, (combat.timeLimit ?? 0) - elapsed)));
  const siege = combat.lastSiege && elapsed - combat.lastSiege.at <= 1.9 ? combat.lastSiege.team : undefined;
  const chosen = FIELD_ORDERS.find(order => order.id === combat.fieldOrder?.id);
  const wave = Math.max(1, combat.waveNumber);
  const next = combat.upcomingWave;
  const detail = siege ? (siege === 'ally' ? '我方攻城炮击！' : '敌方攻城炮击！')
    : chosen && elapsed - (combat.fieldOrder?.at ?? 0) < 2.4 ? `已下令：${chosen.name}`
    : next && combat.waveNumber > 0 ? `下波 ${Math.max(1, Math.ceil(next.at - elapsed))} 秒 · ${next.name}`
    : level.waves[wave - 1]?.name ?? '前线交战';
  fill(ctx, r, 9, siege === 'enemy' ? '#753825' : '#69432c');
  text(ctx, `第 ${wave}/${level.waves.length} 波  ·  ${time}`, center, r.y + 13, 13, '#fff0bd', true);
  text(ctx, detail, center, r.y + 31, 11, '#ffe4ab');
}

function drawFieldOrders(ctx: CanvasRenderingContext2D, layout: ReturnType<typeof battleLayout>, view: Viewport, state: BattleState, controls: readonly Control[]) {
  const r = layout.orderPanel, center = r.x + r.w / 2;
  modal(ctx, view, r);
  text(ctx, '主公军令', center, r.y + 30, 24, '#603721', true);
  const earned = state.combat.merit >= (state.level?.meritNeeded ?? 0);
  text(ctx, earned ? `已获 ${state.combat.merit} 点战功 · 三选一` : '军令已送达 · 本局仅选一次', center, r.y + 55, 12, '#795035');
  for (const [index, ctl] of controls.entries()) {
    const order = FIELD_ORDERS[index], q = ctl.rect;
    if (!order) continue;
    fill(ctx, q, 9, order.color);
    border(ctx, q, 9, '#ffe2a9', 1.25);
    text(ctx, order.name, center, q.y + q.h * .34, 16, '#fff4ce', true);
    text(ctx, order.detail, center, q.y + q.h * .71, q.w < 225 ? 10 : 11, '#fff1cc');
  }
}

export function drawHud(ctx: CanvasRenderingContext2D, art: Art, layout: ReturnType<typeof battleLayout>, view: Viewport, state: BattleState, controls: readonly Control[],
  drawPopups?: () => void) {
  ctx.save();
  const timeLimit = state.combat.timeLimit;
  const { ally, enemy } = state.combat.carts;
  drawCartHealth(ctx, art, 'enemy', layout.enemy, enemy.hp, enemy.maxHp, state.enemyNickname, trailingTroopHp(enemy, state.debrisTime));
  drawCartHealth(ctx, art, 'ally', layout.ally, ally.hp, ally.maxHp, undefined, trailingTroopHp(ally, state.debrisTime));
  drawPopups?.();

  levelHud(ctx, layout, state);
  if (!state.level && timeLimit !== undefined && (state.phase === 'running' || state.phase === 'paused')) {
    const { pauseFace, scale } = layout;
    drawBattleCountdown(ctx, { x: pauseFace.x + pauseFace.w / 2, y: pauseFace.y + pauseFace.h + 26 * scale }, scale, timeLimit - state.elapsed);
  }

  if (state.phase === 'tactics') {
    drawFieldOrders(ctx, layout, view, state, controls);
  } else if (state.phase === 'arranging') {
    const r = layout.board;
    const center = r.x + r.w / 2;
    modal(ctx, view, r);
    text(ctx, '我方战将布阵', center, r.y + 34, 23, '#603721', true);
    text(ctx, state.selectedSlot === undefined ? '按号位依次上场，点两位战将换位' : '选择另一个坑位换位，再点已选坑位可取消', center, r.y + 64, 11, '#795035');
    const roster = state.alliedGenerals;
    controls.forEach((ctl, index) => {
      if (ctl.action === 'confirm') button(ctx, ctl);
      else if (roster[index]) generalCard(ctx, art, ctl, roster[index], index);
    });
  } else if (state.phase === 'paused' || state.combat.result) {
    const r = layout.panel;
    modal(ctx, view, r);
    const name = state.phase === 'paused' ? '战斗暂停' : state.phase === 'won' ? '战斗胜利' : state.phase === 'lost' ? '战斗失败' : '战斗平局';
    const cartHp = `我方 ${ally.hp} · 敌方 ${enemy.hp}`;
    const limitReached = state.combat.timeLimitReached && ally.hp > 0 && enemy.hp > 0;
    const subtitle = state.phase === 'paused' ? (state.level ? '继续后恢复当前波次' : '继续后恢复战斗')
      : `${limitReached ? '时间到' : seconds(state.elapsed)} · ${cartHp}`;
    text(ctx, name, r.x + r.w / 2, r.y + 39, 26, '#603721', true);
    text(ctx, subtitle, r.x + r.w / 2, r.y + 72, 12, '#795035');
  }
  if (state.phase !== 'arranging' && state.phase !== 'tactics') for (const ctl of controls) {
    const image = ctl.action === 'pause' ? art.hud?.['pause-button'] : undefined;
    if (image) {
      const { x, y, w, h } = layout.pauseFace;
      ctx.drawImage(image, x, y, w, h);
    } else button(ctx, ctl);
  }
  ctx.restore();
}
