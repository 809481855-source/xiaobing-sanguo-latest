import { HUD_DIGITS, HUD_SPRITES } from './catalog.ts';
import type { HudSprite, Team } from './catalog.ts';
import type { Art } from './art.ts';
import type { Point, Rect } from './layout.ts';
import { damageNumberOffset, damageNumberPose, damageNumberRest } from './damage-number-motion.ts';
import { trailingTroopHp } from './combat/damage.ts';
import type { Impact, Soldier } from './combat/model.ts';
import { drawCachedLayer } from './static-canvas-layer.ts';

const clamp01 = (value: number) => Math.max(0, Math.min(1, value));
const ICONS = ['critical-icon-1', 'critical-icon-2', 'critical-icon-3'] as const;
const ICON_GAPS = [5, 5, 6] as const;
const POPUP_GAP = 2;
const POPUP_RIGHT = 14;
// The outlined numerals extend up to 3 units below the atlas baseline.
const DIGIT_OUTLINE_BELOW_BASELINE = 3;
// Close offsets only; a crowded unit must not send its number to a different part of the field.
const POPUP_NUDGES = [[12, 0], [-12, 0], [0, -12], [12, -12], [-12, -12], [0, -24]] as const;
const COMBO_NUDGES = [...POPUP_NUDGES, [24, 0], [-24, 0], [18, -20], [-18, -20], [0, -36]] as const;
// Independent frame widths in battlefield units; not tied to HP or body scale.
const STANDARD_TROOP_BAR_WIDTH = 46;
export const TROOP_HEALTH_BAR_WIDTH = { standard: STANDARD_TROOP_BAR_WIDTH, enemyElite: 92, storyBoss: 2.5 * STANDARD_TROOP_BAR_WIDTH } as const;
export const GENERAL_BAR = { base: { w: 70, h: 14 }, fill: { w: 66, h: 10 } } as const;

export function damageNumberStyle(amount: number, critical = false) {
  const value = Math.round(amount);
  const text = String(value);
  const tier = Math.min(2, Math.max(0, text.length - 1));
  // Keep the atlas tiers, but distinguish different amounts within the same tier too.
  const sizeScale = .9 + .075 * Math.min(4, Math.log10(Math.max(1, value)));
  return { text, sizeScale, row: (critical ? 3 : 0) + tier, icon: critical ? ICONS[tier] : undefined, gap: critical ? ICON_GAPS[tier] : 0 };
}

function numberWidth(text: string, row: number) {
  return [...text].reduce((width, char) => width + (HUD_DIGITS.rows[row].advance[HUD_DIGITS.chars.indexOf(char)] ?? 0), 0);
}

function drawNumber(ctx: CanvasRenderingContext2D, art: Art, text: string, row: number, left: number, y: number, scale: number) {
  const atlas = art.hud?.['battle-digits'];
  const metrics = HUD_DIGITS.rows[row];
  if (!atlas) {
    // Keep numeric feedback readable if a host supplies incomplete art.
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.font = `bold ${metrics.size * scale}px sans-serif`;
    ctx.lineJoin = 'round'; ctx.lineWidth = (row === 6 ? 2 : 4) * scale;
    ctx.strokeStyle = '#000'; ctx.fillStyle = row >= 3 && row <= 5 ? '#fd604b' : '#fff';
    ctx.strokeText(text, left, y); ctx.fillText(text, left, y);
    return;
  }
  const { tileW, tileH, resolution, padX, baseline, chars } = HUD_DIGITS;
  for (let pass = 0; pass < 2; pass++) {
    let x = left;
    for (const char of text) {
      const glyph = chars.indexOf(char);
      if (glyph < 0) continue;
      ctx.drawImage(atlas, glyph * tileW * resolution, (row * 2 + pass) * tileH * resolution,
        tileW * resolution, tileH * resolution, x - padX * scale, y + (metrics.capHeight / 2 - baseline) * scale,
        tileW * scale, tileH * scale);
      x += metrics.advance[glyph] * scale;
    }
  }
}

// Only a bar that was actually drawn supplies this ownership marker.
export type DamagePopupAnchor = Point & { barTeam?: Team };

function drawPopupLeader(ctx: CanvasRenderingContext2D, anchor: DamagePopupAnchor, to: Point, accent: number, view?: Rect) {
  if (!anchor.barTeam) return;
  const x = anchor.x + POPUP_RIGHT, y = anchor.y - 2.5;
  if (view && (x < view.x + 3 || x > view.x + view.w - 3 || y < view.y + 2 || y > view.y + view.h - 2)) return;
  ctx.save();
  ctx.globalAlpha *= .54 + .38 * accent;
  ctx.strokeStyle = '#392119';
  ctx.fillStyle = anchor.barTeam === 'enemy' ? '#ff7752' : '#a4e662';
  ctx.lineCap = 'round';
  // A short pointer only: edge-clamped numbers never draw a line across the fight.
  if (to.y < y - 1 && Math.hypot(to.x - x, to.y - y) <= 34) {
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(to.x, to.y);
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = ctx.fillStyle;
    ctx.stroke();
  }
  const w = 4 + 2 * accent;
  ctx.fillRect(x - w / 2, y - 1, w, 2);
  ctx.restore();
}

function damagePopup(ctx: CanvasRenderingContext2D, art: Art, hit: Impact, time: number, anchor?: DamagePopupAnchor, view?: Rect) {
  if (hit.damage <= 0) return;
  const pose = damageNumberPose(time - hit.at, !!hit.critical);
  if (!pose) return;
  const style = damageNumberStyle(hit.damage, hit.critical);
  const image = style.icon && art.hud?.[style.icon];
  const icon = style.icon && image ? HUD_SPRITES[style.icon] : undefined;
  const inset = icon ? icon.w + style.gap : 0;
  const { size, capHeight, advance } = HUD_DIGITS.rows[style.row];
  const { tileW, tileH, padX, baseline, chars } = HUD_DIGITS;
  let width = numberWidth(style.text, style.row);
  let left = inset - padX, right = inset + width - (advance[chars.indexOf(style.text.slice(-1))] ?? 0) + tileW - padX;
  let top = capHeight / 2 - baseline, bottom = top + tileH;
  const ink = { left: inset - 3, right: inset + width + 3,
    top: -capHeight / 2 - 3, bottom: capHeight / 2 + DIGIT_OUTLINE_BELOW_BASELINE };
  if (!art.hud?.['battle-digits']) {
    ctx.save();
    ctx.font = `bold ${size}px sans-serif`;
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    const measured = ctx.measureText?.(style.text);
    ctx.restore();
    width = measured?.width ?? width;
    left = inset - Math.max(0, measured?.actualBoundingBoxLeft ?? 0) - 2;
    right = inset + Math.max(width, measured?.actualBoundingBoxRight ?? 0) + 2;
    top = -Math.max(size / 2, measured?.actualBoundingBoxAscent ?? 0) - 2;
    bottom = Math.max(size / 2, measured?.actualBoundingBoxDescent ?? 0) + 2;
    Object.assign(ink, { left, right, top, bottom });
  }
  if (icon) {
    left = Math.min(0, left); right = Math.max(icon.w, right);
    top = Math.min(top, -icon.h / 2); bottom = Math.max(bottom, icon.h / 2);
    ink.left = Math.min(0, ink.left); ink.right = Math.max(icon.w, ink.right);
    ink.top = Math.min(ink.top, -icon.h / 2); ink.bottom = Math.max(ink.bottom, icon.h / 2);
  }
  const scaleFor = (factor: number) => {
    const scale = factor * style.sizeScale;
    return view ? Math.min(scale, view.w / (right - left), view.h / (bottom - top)) : scale;
  };
  const positionFor = (scale: number, rise: number, drift: number) => {
    const x = (anchor?.x ?? hit.x) + POPUP_RIGHT + drift - (inset + width) * scale / 2;
    // Align the visible ink to the bar, while clamping the whole sprite tile to the viewport.
    const y = (anchor?.y ?? hit.y - 33) - POPUP_GAP - ink.bottom * scale - rise;
    return (dx = 0, dy = 0): Rect => {
      const originX = view ? fit(x + dx, view.x - left * scale, view.x + view.w - right * scale) : x + dx;
      const originY = view ? fit(y + dy, view.y - top * scale, view.y + view.h - bottom * scale) : y + dy;
      return { x: originX + left * scale, y: originY + top * scale, w: (right - left) * scale, h: (bottom - top) * scale };
    };
  };
  const fit = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
  const scale = scaleFor(pose.scale);
  const place = positionFor(scale, pose.rise, pose.drift);
  const rest = damageNumberRest(!!hit.critical);
  // Reserve only the readable ink, not the clear atlas padding. Calculate this at
  // the settled size so the animated punch cannot flip a number into another lane.
  const restScale = scaleFor(rest.scale);
  const parked = positionFor(restScale, rest.rise, rest.drift);
  const reserve = (dx: number, dy: number): Rect => {
    const box = parked(dx, dy);
    return { x: box.x + (ink.left - left) * restScale - 1, y: box.y + (ink.top - top) * restScale - 1,
      w: (ink.right - ink.left) * restScale + 2, h: (ink.bottom - ink.top) * restScale + 2 };
  };
  const paint = (box: Rect, showLeader = false) => {
    const drawX = box.x - left * scale, drawY = box.y - top * scale;
    ctx.save();
    ctx.globalAlpha = pose.alpha;
    if (showLeader && anchor?.barTeam) {
      const center = drawX + (inset + width) * scale / 2;
      const span = Math.max(0, ((inset + width) / 2 - 3) * scale);
      drawPopupLeader(ctx, anchor, {
        x: fit(anchor.x + POPUP_RIGHT, center - span, center + span),
        y: drawY + ink.bottom * scale + 1,
      }, pose.accent, view);
    }
    if (icon && image) ctx.drawImage(image, drawX, drawY - icon.h * scale / 2, icon.w * scale, icon.h * scale);
    drawNumber(ctx, art, style.text, style.row, drawX + inset * scale, drawY, scale);
    ctx.restore();
  };
  const bounds = (box: Rect): Rect => ({
    x: box.x + (ink.left - left) * scale, y: box.y + (ink.top - top) * scale,
    w: (ink.right - ink.left) * scale, h: (ink.bottom - ink.top) * scale,
  });
  return { place, reserve, paint, bounds };
}

export function drawDamageNumber(ctx: CanvasRenderingContext2D, art: Art, hit: Impact, time: number, anchor?: DamagePopupAnchor, view?: Rect) {
  const popup = damagePopup(ctx, art, hit, time, anchor, view);
  if (popup) popup.paint(popup.place(), true);
}

const overlapArea = (a: Rect, b: Rect) => {
  const width = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  if (width <= 0) return 0;
  const height = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return height > 0 ? width * height : 0;
};

function overlapScore(box: Rect, placed: readonly Rect[], stopAt = Infinity) {
  let score = 0;
  for (const other of placed) {
    score += overlapArea(box, other);
    if (score >= stopAt) break; // Scores only grow; this candidate cannot improve on the current one.
  }
  return score;
}

export function layoutDamagePopups(ctx: CanvasRenderingContext2D, art: Art, hits: readonly Impact[], time: number,
  anchors: ReadonlyMap<string, DamagePopupAnchor>, view?: Rect, protectedBodies: readonly Rect[] = []) {
  const placed: Rect[] = [];
  const result: { hit: Impact; bounds: Rect; paint: () => void }[] = [];
  const leaderHit = new Map<string, Impact>();
  for (const hit of hits) {
    const anchor = anchors.get(hit.targetId);
    const popup = damagePopup(ctx, art, hit, time, anchor, view);
    if (!popup) continue;
    const previous = leaderHit.get(hit.targetId);
    const laneIndex = hit.numberLane ?? 0;
    // Point at the primary, nearest segment instead of drawing an extra stem for the combo.
    if (anchor?.barTeam && (!previous || laneIndex <= (previous.numberLane ?? 0))) leaderHit.set(hit.targetId, hit);
    const lane = damageNumberOffset(laneIndex);
    let bestX = lane, bestY = 0;
    let best = popup.reserve(bestX, bestY), least = overlapScore(best, placed);
    if (least) {
      const nudges = laneIndex ? COMBO_NUDGES : POPUP_NUDGES;
      // All candidates share the same dimensions; clamping to the viewport is monotone.
      // Distant popups cannot overlap any candidate in this small envelope.
      const upper = popup.reserve(lane - (laneIndex ? 24 : 12), laneIndex ? -36 : -24);
      const right = popup.reserve(lane + (laneIndex ? 24 : 12), 0);
      const envelope = { x: upper.x, y: upper.y, w: right.x + right.w - upper.x, h: right.y + right.h - upper.y };
      const neighbors = placed.filter(other => overlapArea(envelope, other) > 0);
      for (const [dx, dy] of nudges) {
        const box = popup.reserve(lane + dx, dy);
        const overlap = overlapScore(box, neighbors, least);
        if (overlap < least) {
          best = box; least = overlap; bestX = lane + dx; bestY = dy;
          if (!least) break;
        }
      }
    }
    // Keep an actual story Boss visible even when numbers from nearby units overlap it.
    // Search farther only for a collision with a protected body; otherwise preserve the
    // usual compact layout. If no safe location exists, omit the visual, not damage.
    let position = popup.place(bestX, bestY);
    if (protectedBodies.some(body => overlapArea(popup.bounds(position), body) > 0)) {
      let found = false, score = Infinity;
      for (const dy of [0, -48, 48, -96, 96, -160, 160, -240, 240, -320, 320]) {
        for (const dx of [-100, 100, -180, 180, -260, 260, -360, 360, 0]) {
          const trial = popup.place(lane + dx, dy);
          const ink = popup.bounds(trial);
          if (protectedBodies.some(body => overlapArea(ink, body) > 0)) continue;
          const reserved = popup.reserve(lane + dx, dy);
          const candidate = overlapScore(reserved, placed) * 1000 + Math.abs(dx) + Math.abs(dy);
          if (candidate < score) { found = true; score = candidate; position = trial; best = reserved; }
        }
      }
      if (!found) continue;
    }
    result.push({ hit, bounds: popup.bounds(position), paint: () => popup.paint(position, leaderHit.get(hit.targetId) === hit) });
    placed.push(best);
  }
  return result;
}

export function drawDamagePopups(ctx: CanvasRenderingContext2D, art: Art, hits: readonly Impact[], time: number,
  anchors: ReadonlyMap<string, DamagePopupAnchor>, view?: Rect) {
  for (const { paint } of layoutDamagePopups(ctx, art, hits, time, anchors, view)) paint();
}

function paintBarSprite(ctx: CanvasRenderingContext2D, art: Art, key: HudSprite, dest: Rect, fallback: string, fraction = 1) {
  fraction = clamp01(fraction);
  if (fraction <= 0) return;
  const src = HUD_SPRITES[key], image = art.hud?.[key];
  const width = dest.w * fraction;
  if (image) ctx.drawImage(image, 0, 0, src.w * fraction, src.h, dest.x, dest.y, width, dest.h);
  else { ctx.fillStyle = fallback; ctx.fillRect(dest.x, dest.y, width, dest.h); }
}

function paintBarLayer(ctx: CanvasRenderingContext2D, art: Art, key: HudSprite, base: HudSprite, dest: Rect,
  fallback: string, fraction = 1) {
  const src = HUD_SPRITES[key], frame = HUD_SPRITES[base];
  const sx = dest.w / frame.w, sy = dest.h / frame.h;
  paintBarSprite(ctx, art, key, {
    x: dest.x + (src.x - frame.x) * sx, y: dest.y + (src.y - frame.y) * sy, w: src.w * sx, h: src.h * sy,
  }, fallback, fraction);
}

/** A loss segment occupies only the part removed by the most recent hit. */
function paintLossSegment(ctx: CanvasRenderingContext2D, art: Art, fill: Rect, life: number, trail: number) {
  const start = clamp01(life), end = clamp01(trail);
  if (end <= start) return;
  if (!art.hud?.['troop-hp-loss']) ctx.save();
  paintBarSprite(ctx, art, 'troop-hp-loss', { ...fill, x: fill.x + fill.w * start, w: fill.w * (end - start) }, '#fff');
  if (!art.hud?.['troop-hp-loss']) ctx.restore();
}

// Troop bars are graphical only; damage popups render separately above them.
export function drawTroopHealth(ctx: CanvasRenderingContext2D, art: Art, unit: Soldier, x: number, y: number, time: number,
  hud?: { width: number; scale: number }) {
  const base = 'troop-hp-base';
  const scale = hud?.scale ?? 1;
  const w = (hud?.width ?? (unit.team === 'enemy' && unit.elite ? TROOP_HEALTH_BAR_WIDTH.enemyElite : TROOP_HEALTH_BAR_WIDTH.standard)) * scale;
  const h = HUD_SPRITES[base].h * scale;
  const dest = { x: x - w / 2, y, w, h };
  // Shared two-unit border; widening the HUD bar does not thicken its frame.
  const border = 2 * scale;
  const fill = { x: dest.x + border, y: y + border, w: w - 2 * border, h: h - 2 * border };
  const life = unit.hp / unit.maxHp;
  const trail = trailingTroopHp(unit, time) / unit.maxHp;
  const color = `troop-hp-${unit.team}` as const;
  // Image-only bars do not modify Canvas state. Save only when painting a fallback color.
  const fallback = !art.hud?.[base] || !art.hud[color] || (trail > life && !art.hud['troop-hp-loss']);
  if (fallback) ctx.save();
  paintBarSprite(ctx, art, base, dest, '#21130b');
  paintBarSprite(ctx, art, color, fill, unit.team === 'ally' ? '#90ee54' : '#ef4425', life);
  if (trail > life) {
    const start = clamp01(life), end = clamp01(trail);
    paintBarSprite(ctx, art, 'troop-hp-loss', { ...fill, x: fill.x + fill.w * start, w: fill.w * (end - start) }, '#fff');
  }
  if (fallback) ctx.restore();
  // Preserve HP colors and show team only around the existing transient troop bar.
  ctx.save();
  ctx.strokeStyle = unit.team === 'ally' ? '#358fe9' : '#e34242';
  ctx.globalAlpha = .9;
  ctx.lineWidth = Math.max(1, 1.5 * scale);
  ctx.strokeRect(dest.x, dest.y, dest.w, dest.h);
  ctx.restore();
}

function paintCartHealthLayers(ctx: CanvasRenderingContext2D, art: Art, team: Team, dest: Rect, hp: number, maxHp: number, trailHp: number) {
  const base = `cart-hp-${team}-base` as const;
  paintBarLayer(ctx, art, base, base, dest, '#1e120c');
  paintBarLayer(ctx, art, `cart-hp-${team}-fill`, base, dest, team === 'ally' ? '#90ee54' : '#ef4425', hp / maxHp);
  const src = HUD_SPRITES[`cart-hp-${team}-fill`], frame = HUD_SPRITES[base];
  const sx = dest.w / frame.w, sy = dest.h / frame.h;
  paintLossSegment(ctx, art, { x: dest.x + (src.x - frame.x) * sx, y: dest.y + (src.y - frame.y) * sy, w: src.w * sx, h: src.h * sy }, hp / maxHp, trailHp / maxHp);
}

export function drawGeneralHealth(ctx: CanvasRenderingContext2D, art: Art, team: Team, x: number, y: number, hp: number, maxHp: number, trailHp = hp) {
  const { base, fill } = GENERAL_BAR;
  const baseKey = `cart-hp-${team}-base` as const, fillKey = `cart-hp-${team}-fill` as const;
  const fallback = !art.hud?.[baseKey] || !art.hud[fillKey];
  if (fallback) ctx.save();
  paintBarSprite(ctx, art, baseKey, { ...base, x: x - base.w / 2, y }, '#1e120c');
  paintBarSprite(ctx, art, fillKey, { ...fill, x: x - fill.w / 2, y: y + (base.h - fill.h) / 2 },
    team === 'ally' ? '#90ee54' : '#ef4425', hp / maxHp);
  paintLossSegment(ctx, art, { ...fill, x: x - fill.w / 2, y: y + (base.h - fill.h) / 2 }, hp / maxHp, trailHp / maxHp);
  if (fallback) ctx.restore();
}

export function drawCartHealth(ctx: CanvasRenderingContext2D, art: Art, team: Team, dest: Rect, hp: number, maxHp: number,
  nickname = team === 'ally' ? '主公' : '敌方', trailHp = hp) {
  const text = `${Math.ceil(Math.max(0, hp))}/${maxHp}`;
  const base = `cart-hp-${team}-base` as const, fill = `cart-hp-${team}-fill` as const;
  const scale = dest.w / HUD_SPRITES[base].w;
  const width = numberWidth(text, 6);
  // Leave room for the outlined nickname, digit gutters, and any glyph overhang.
  const half = Math.max(dest.w / 2 + 2, (nickname.length * 28 + 12) * scale / 2, (width / 2 + HUD_DIGITS.tileW) * scale);
  if (drawCachedLayer(ctx, `cart-${team}`, { x: dest.x + dest.w / 2 - half, y: dest.y - 48 * scale,
    w: half * 2, h: dest.h + 58 * scale },
    [dest.x, dest.y, dest.w, dest.h, hp, maxHp, trailHp, nickname, art.hud?.[base], art.hud?.[fill], art.hud?.['troop-hp-loss'], art.hud?.['battle-digits']],
    target => paintCartHealth(target, art, team, dest, hp, maxHp, nickname, text, width, scale, trailHp))) return;
  paintCartHealth(ctx, art, team, dest, hp, maxHp, nickname, text, width, scale, trailHp);
}

function paintCartHealth(ctx: CanvasRenderingContext2D, art: Art, team: Team, dest: Rect, hp: number, maxHp: number,
  nickname: string, text: string, width: number, scale: number, trailHp: number) {
  ctx.save();
  paintCartHealthLayers(ctx, art, team, dest, hp, maxHp, trailHp);
  drawNumber(ctx, art, text, 6, dest.x + (dest.w - width * scale) / 2, dest.y + dest.h / 2, scale);
  const x = dest.x + dest.w / 2, y = dest.y - 24 * scale;
  ctx.font = `bold ${24 * scale}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 4 * scale;
  ctx.strokeStyle = '#000';
  ctx.strokeText(nickname, x, y);
  ctx.fillStyle = '#fff';
  ctx.fillText(nickname, x, y);
  ctx.restore();
}
