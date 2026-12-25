import type { Art } from './art.ts';
import type { Troop, TroopSprite } from './catalog.ts';
import { STRIKE_TIME } from './combat/config.ts';
import type { Soldier } from './combat/model.ts';
import { troopVisualFacing, troopVisuallyWalking } from './combat/troop-presentation.ts';
import { ATTACK_DIRECTIONS } from './directional-actor.ts';

export const TROOP_ATTACK_CELL = { w: 184, h: 152, footX: 92, footY: 126, columns: 4 } as const;
export const TROOP_BODY_HEIGHT = 72;
export const TROOP_RENDER_SCALE = .765;
export const TROOP_LEGACY_BODY = { guard: { footY: 92, topY: 19 }, lancer: { footY: 99, topY: 23 }, archer: { footY: 91, topY: 17 }, cavalry: { footY: 109, topY: 22 } } as const;
export const troopAttackAtlases: Partial<Record<TroopSprite, { file: string; jobs: readonly string[] }>> = {};

export function troopLegacyScale(troop: Troop): number {
  const { footY, topY } = TROOP_LEGACY_BODY[troop];
  return TROOP_RENDER_SCALE * TROOP_BODY_HEIGHT / (footY - topY);
}

/** Read the shared sim cues. A turn only changes the row; size and pivot are constant. */
export function troopBattleFrame(art: Art, unit: Soldier, time: number) {
  const key = `${unit.team}-${unit.troop}` as const;
  const image = art.troopAttacks?.[key];
  if (!image || unit.hero || unit.entry || unit.fallAt !== undefined || unit.knockback || !unit.hp) return;
  const releasing = time < unit.strikeUntil;
  const swingAt = unit.mode === 'windup' ? unit.swingAt : undefined;
  const aiming = swingAt !== undefined;
  if (!releasing && !aiming && troopVisuallyWalking(unit, time)) return;
  const row = ATTACK_DIRECTIONS.indexOf(troopVisualFacing(unit, time));
  const col = releasing ? unit.strikeUntil - time > STRIKE_TIME * .55 ? 2 : 3
    : swingAt !== undefined && swingAt - time <= unit.stats.windup * .74 ? 1 : 0;
  return { image, sourceX: col * TROOP_ATTACK_CELL.w, sourceY: row * TROOP_ATTACK_CELL.h };
}
