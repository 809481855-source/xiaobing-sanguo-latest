import type { LordPortrait, Team } from './catalog.ts';
import type { Cannon, Pos } from './combat/model.ts';
import { ATTACK_DIRECTIONS, facingToward } from './directional-actor.ts';
import type { Phase } from './layout.ts';

type CombatAngle = 'left' | 'center' | 'right';

// From the fixed camera, the upper lord shows the front and the lower lord shows the back.
const COMBAT_PORTRAITS = {
  ally: { left: 'lord-player-north-west', center: 'lord-player-north', right: 'lord-player-north-east' },
  enemy: { left: 'lord-player-south-west', center: 'lord-player', right: 'lord-player-south-east' },
} as const satisfies Record<Team, Record<CombatAngle, LordPortrait>>;

// A center lane keeps small lateral motion from flipping the portrait.
const CENTER_HALF_WIDTH = 56;
const STEP_IN = .17;
const HOLD_AFTER_SHOT = .16;
const RETURN_TIME = .44;
const STEP_X = 9;
const STEP_Y = 5;

export function lordInCombat(phase: Phase) {
  return phase === 'running' || phase === 'paused' || phase === 'tactics';
}

export function lordRestSprite(team: Team, phase: Phase): LordPortrait {
  return lordInCombat(phase) ? COMBAT_PORTRAITS[team].center : 'lord-player';
}

function ease(value: number) {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
}

/** Art only. The shot's snapshot keeps the direction stable until recovery ends. */
export function lordAttackFrame(anchor: Pos, phase: Phase, cannon: Cannon | undefined, aimTarget: Pos | undefined, time: number) {
  if (!lordInCombat(phase) || !cannon) return;
  const age = cannon.flash ? time - cannon.flash.at : Infinity;
  const afterShot = age >= 0 && age < HOLD_AFTER_SHOT + RETURN_TIME && cannon.shotTarget !== undefined;
  const aim = cannon.aim;
  const target = afterShot ? cannon.shotTarget : aim ? aimTarget : undefined;
  const direction = facingToward(anchor, target);
  if (direction === 'idle') return;
  const row = ATTACK_DIRECTIONS.indexOf(direction);
  const column = afterShot ? age < HOLD_AFTER_SHOT ? 2 : 3
    : aim && time >= aim.fireAt - Math.min(STEP_IN, cannon.stats.windup) ? 1 : 0;
  return { row, column };
}

/** Only the presentation changes: neither the cart nor any weapon/hitbox moves with the portrait. */
export function lordPose(anchor: Pos, team: Team, phase: Phase, cannon: Cannon | undefined, aimTarget: Pos | undefined, time: number):
  { sprite: LordPortrait; dx: number; dy: number } {
  const rest = { sprite: lordRestSprite(team, phase), dx: 0, dy: 0 };
  if (!lordInCombat(phase)) return rest;
  const aim = cannon?.aim;
  const aiming = aim !== undefined && aimTarget !== undefined;
  const age = cannon?.flash ? time - cannon.flash.at : Infinity;
  const followingShot = age >= 0 && age < HOLD_AFTER_SHOT + RETURN_TIME;
  const target = aiming ? aimTarget : followingShot ? cannon?.shotTarget : undefined;
  if (!target) return rest;

  const dx = target.x - anchor.x, dy = target.y - anchor.y;
  const distance = Math.hypot(dx, dy);
  if (!distance) return rest;
  const angle: CombatAngle = dx < -CENTER_HALF_WIDTH ? 'left' : dx > CENTER_HALF_WIDTH ? 'right' : 'center';
  const windup = cannon?.stats.windup ?? 0;
  const weight = aiming ? (windup > 0 ? ease((time - aim.fireAt + windup) / Math.min(STEP_IN, windup)) : 1)
    : 1 - ease((age - HOLD_AFTER_SHOT) / RETURN_TIME);
  const sprite = COMBAT_PORTRAITS[team][angle];
  return { sprite, dx: dx / distance * STEP_X * weight, dy: dy / distance * STEP_Y * weight };
}
