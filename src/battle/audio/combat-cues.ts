import type { CombatVisuals } from '../combat/presentation.ts';
import { isHeroAttackStyle } from '../combat/attack-style.ts';
import type { HeroAttackStyle } from '../combat/attack-style.ts';
import type { Cue } from './audio.ts';

export type TimedCue = { at: number; cue: Cue };
type RecentCombat = Pick<CombatVisuals, 'elapsed' | 'impacts' | 'heroSkillCues' | 'carts' | 'shellMisses'>;
const SKILL_CASTS: Record<HeroAttackStyle, Cue> = {
  twin: 'skill-twin', iron: 'skill-iron', jade: 'skill-jade', thunder: 'skill-thunder',
  halberd: 'skill-halberd', wind: 'skill-wind', shadow: 'skill-shadow', petal: 'skill-petal', flame: 'skill-flame',
};

/** At most one of each kind per simulation tick, not per target or draw callback. */
export function combatCues(combat: RecentCombat, after: number, out: TimedCue[] = []): readonly TimedCue[] {
  out.length = 0;
  if (combat.elapsed <= after) return out;
  let lastHit = Infinity, lastBlast = Infinity;
  const { impacts, heroSkillCues, shellMisses, carts, elapsed } = combat;
  for (let i = impacts.length - 1; i >= 0; i--) {
    const hit = impacts[i];
    if (hit.at <= after) break; // CombatCore appends in tick order.
    if (hit.at > elapsed || hit.damage <= 0) continue;
    if (hit.kind === 'shell' && lastBlast !== hit.at) {
      out.push({ at: hit.at, cue: 'cannon-blast' });
      lastBlast = hit.at;
    } else if (isHeroAttackStyle(hit.style) && lastHit !== hit.at) {
      out.push({ at: hit.at, cue: 'hero-hit' });
      lastHit = hit.at;
    }
  }
  for (let i = shellMisses.length - 1; i >= 0; i--) {
    const at = shellMisses[i].at;
    if (at <= after) break;
    if (at <= elapsed && lastBlast !== at) {
      if (!out.some(e => e.at === at && e.cue === 'cannon-blast')) out.push({ at, cue: 'cannon-blast' });
      lastBlast = at;
    }
  }
  // A cart cannot fire twice within the maximum 250 ms combat advance.
  const allyShot = carts.ally?.cannon?.flash?.at, enemyShot = carts.enemy?.cannon?.flash?.at;
  if (allyShot !== undefined && allyShot > after && allyShot <= elapsed) out.push({ at: allyShot, cue: 'cannon-fire' });
  if (enemyShot !== undefined && enemyShot !== allyShot && enemyShot > after && enemyShot <= elapsed) out.push({ at: enemyShot, cue: 'cannon-fire' });
  if (heroSkillCues) {
    let lastCast = Infinity;
    for (let i = heroSkillCues.length - 1; i >= 0; i--) {
      const { kind, at, style } = heroSkillCues[i];
      if (kind === 'muzzle' && at > after && at <= elapsed && lastCast !== at) {
        out.push({ at, cue: SKILL_CASTS[style] });
        lastCast = at;
      }
    }
  }
  if (out.length > 1) out.sort((a, b) => a.at - b.at);
  return out;
}
