import { COMBAT_STEP } from '../config.ts';
import { heroCastSocket, heroReleaseDirection, heroVisualCastSocket } from '../hero-skill-origin.ts';
import type { HeroCastSocket } from '../hero-skill-origin.ts';
import type { CombatBoard, HeroSkillCue, HeroSkillInterceptor, HeroWave, Pos, Projectile } from '../model.ts';

// Keep both blades inside one weapon swing, rather than staging a second swing.
export const JADE_DOUBLE_SLASH = { gap: 4 * COMBAT_STEP, smallScale: .72, smallDamageRatio: .35 } as const;
export type JadeSlashStage = 'big' | 'small';
type JadeWave = HeroWave & { jadeStage?: JadeSlashStage };
export type GuanYuFollowUp = { at: number; shot: Projectile & { heroWave: JadeWave } };
type JadeMuzzle = Extract<HeroSkillCue, { kind: 'muzzle' }> & { jadeStage: 'small' };

/** A close target can project behind the knife's socket. Keep the same launch-to-target
 * distance and carry, but send the sweep through that target along the visible swing, not backward.
 */
export function guanYuLaunchOrigin(socket: HeroCastSocket, hitCenter: Pos): Pos {
  const aim = { dirX: hitCenter.x - socket.x, dirY: hitCenter.y - socket.y };
  if (heroReleaseDirection(socket, aim) === aim) return socket;
  const distance = Math.max(1, Math.hypot(aim.dirX, aim.dirY));
  return { x: hitCenter.x - socket.dirX * distance, y: hitCenter.y - socket.dirY * distance };
}

/** Reserve the second part of this ordinary cast's damage, without making it a live projectile yet. */
export function armGuanYuFollowUp(shot: Projectile, time: number, targetDistance: number, carry: number): GuanYuFollowUp | undefined {
  const wave: JadeWave | undefined = shot.heroWave;
  if (!wave || wave.style !== 'jade' || shot.heroCast?.hero !== 'hero-guan-yu' || wave.variant !== 'main') return;
  const damage = Math.floor(shot.damage * JADE_DOUBLE_SLASH.smallDamageRatio);
  shot.damage -= damage;
  wave.jadeStage = 'big';
  return { at: time + JADE_DOUBLE_SLASH.gap, shot: { ...shot, damage,
    heroWave: { ...wave, hits: new Set(), jadeStage: 'small',
      limit: Math.max(1, targetDistance) + carry * JADE_DOUBLE_SLASH.smallScale } } };
}

/** Advance only the armed segment. The shared flying wave still owns collision and damage. */
export function releaseGuanYuFollowUps(board: CombatBoard, queue: GuanYuFollowUp[] | undefined,
  projectiles: Projectile[], cues: HeroSkillCue[], time: number, intercept?: HeroSkillInterceptor) {
  if (!queue?.length) return;
  let pending = 0;
  for (const entry of queue) {
    if (time + 1e-8 < entry.at) { queue[pending++] = entry; continue; }
    const { shot } = entry;
    const source = shot.sourceHeroId ? board.entities.get(shot.sourceHeroId) : undefined;
    if (!source?.hp || source.kind !== 'soldier' || source.heroUltimate?.cast || source.knockback || !shot.heroCast) continue;
    const cast = { ...shot.heroCast, x: source.x, y: source.y };
    const socket = heroCastSocket(cast);
    const muzzle = heroVisualCastSocket(cast, socket);
    if (intercept?.(shot.team, muzzle)) continue;
    const { dirX, dirY } = heroReleaseDirection(socket, shot);
    // Move the locked origin with the caster, preserving the first blade's corrected bearing.
    shot.x = shot.heroWave.origin.x + (cast.x - shot.heroCast.x);
    shot.y = shot.heroWave.origin.y + (cast.y - shot.heroCast.y);
    shot.launchedAt = time;
    shot.heroCast = { ...cast, projectileY: shot.y };
    shot.heroWave.origin = { x: shot.x, y: shot.y };
    projectiles.push(shot);
    const cue: JadeMuzzle = { x: muzzle.x, y: muzzle.y, dirX, dirY, style: 'jade', at: time,
      kind: 'muzzle', depthY: cast.y + 1, jadeStage: 'small' };
    cues.push(cue);
  }
  queue.length = pending;
}

