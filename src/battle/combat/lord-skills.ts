import { TEAMS } from '../catalog.ts';
import { LORD_SKILLS } from './config.ts';
import type { CombatBoard } from './model.ts';

/** Restore a damaged living cart; both modes and both teams share this rule. */
export function updateLordHealing(board: CombatBoard, time: number) {
  for (const team of TEAMS) {
    const cart = board.carts[team];
    const lord = board.commanders?.[team]?.lord;
    if (!lord || !cart?.hp || cart.hp >= cart.maxHp || time + 1e-8 < lord.nextHealAt) continue;
    const count = Math.min(cart.maxHp - cart.hp, Math.max(1, Math.round(cart.maxHp * LORD_SKILLS.heal.fraction)));
    cart.hp += count;
    lord.heal = { at: time, count };
    lord.nextHealAt = time + LORD_SKILLS.heal.cooldown;
  }
}
