import { heroUltimateReady } from './combat/hero-ultimate.ts';
import { heroAttackRadius } from './combat/hero-attack-range.ts';
import type { FieldState } from './combat/presentation.ts';
import type { Soldier } from './combat/model.ts';
import type { Art } from './art.ts';
import { heroCombatFrame } from './hero-sprite.ts';
import type { Point } from './layout.ts';
import { GENERAL_SCALE, HERO_BODY_HEIGHT } from './hero-attack-atlas.ts';

function isSelectable(unit: Soldier) {
  return unit.team === 'ally' && !!unit.hero && unit.hp > 0 && !unit.entry;
}

export function heroAtPoint(units: readonly Soldier[], point: Point) {
  let top: Soldier | undefined;
  for (const unit of units) {
    if (!isSelectable(unit) || Math.abs(point.x - unit.x) > unit.radius + 16 ||
      point.y < unit.y - HERO_BODY_HEIGHT * GENERAL_SCALE - 18 || point.y > unit.y + 22) continue;
    if (!top || unit.y >= top.y) top = unit;
  }
  return top;
}

/** Hit-test the ready prompt above the actual rendered hero, not just its body.
 * The prompt is painted above the health bar, beyond heroAtPoint's body bounds.
 * Keep ordinary hero selection first so an overlapping hero cannot steal a tap.
 */
export function readyHeroUltimateAtPoint(units: readonly Soldier[], point: Point, art: Art, time: number) {
  let nearest: Soldier | undefined;
  let nearestDistance = Infinity;
  for (const unit of units) {
    const energy = unit.heroUltimate;
    if (!isSelectable(unit) || !unit.hero || !heroUltimateReady(energy, time)) continue;
    const frame = heroCombatFrame(art, unit.hero, unit, time, true);
    const height = (frame.footY - frame.topY) * GENERAL_SCALE * frame.scale;
    // Covers the on-screen ready label, bar, and body without making the entire aura clickable.
    if (Math.abs(point.x - unit.x) > Math.max(unit.radius + 16, 38) ||
        point.y < unit.y - height - 62 || point.y > unit.y + 22) continue;
    const distance = (point.x - unit.x) ** 2 + (point.y - (unit.y - height - 26)) ** 2;
    if (distance < nearestDistance) { nearest = unit; nearestDistance = distance; }
  }
  return nearest;
}

export function drawHeroRangePreview(ctx: CanvasRenderingContext2D, state: FieldState) {
  if (!state.rangePreviewHeroId || state.phase !== 'running') return;
  const unit = state.combat.soldiers.find(soldier => soldier.id === state.rangePreviewHeroId);
  if (!unit || !isSelectable(unit)) return;
  const radius = heroAttackRadius(state.combat, unit);
  if (!radius) return;
  ctx.save();
  ctx.globalAlpha = .65;
  ctx.strokeStyle = '#d92d32';
  ctx.lineWidth = 4;
  ctx.setLineDash?.([16, 12]);
  ctx.beginPath();
  ctx.arc(unit.x, unit.y, radius, 0, 2 * Math.PI);
  ctx.stroke();
  ctx.restore();
}
