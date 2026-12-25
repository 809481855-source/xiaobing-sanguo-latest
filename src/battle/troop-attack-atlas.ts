import bank from '../../assets/battle/troop-attacks/manifest.json' with { type: 'json' };
import type { Art } from './art.ts';
import type { Troop, TroopSprite } from './catalog.ts';
import { STRIKE_TIME } from './combat/config.ts';
import type { Soldier } from './combat/model.ts';
import { troopVisualFacing, troopVisuallyWalking } from './combat/troop-presentation.ts';
import { ATTACK_DIRECTIONS } from './directional-actor.ts';

export const TROOP_ATTACK_CELL = bank.atlas;
export const TROOP_BODY_HEIGHT = bank.bodyHeight;
export const TROOP_RENDER_SCALE = .765;
export const TROOP_LEGACY_BODY = bank.legacy;
export const troopAttackAtlases: Partial<Record<TroopSprite, { file: string; jobs: readonly string[] }>> = bank.troops;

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
