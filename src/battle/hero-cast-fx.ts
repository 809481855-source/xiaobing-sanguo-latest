import type { Direction, HeroCast, Pos, Projectile } from './combat/model.ts';
import { heroCastSocket, heroReleaseDirection, heroVisualCastSocket } from './combat/hero-skill-origin.ts';
import type { HeroCastSocket } from './combat/hero-skill-origin.ts';
export { heroCastSocket } from './combat/hero-skill-origin.ts';

const clamp = (n: number) => Math.max(0, Math.min(1, n));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (n: number) => { const p = clamp(n); return p * p * (3 - 2 * p); };

function turn(from: Direction, to: Direction, p: number): Direction {
  if (p <= 0) return from;
  if (p >= 1) return to;
  const angle = Math.atan2(from.dirY, from.dirX) + p * Math.atan2(
    from.dirX * to.dirY - from.dirY * to.dirX, from.dirX * to.dirX + from.dirY * to.dirY);
  return { dirX: Math.cos(angle), dirY: Math.sin(angle) };
}

export type HeroWavePose = Pos & Direction & { depthY: number };
const releaseSockets = new WeakMap<HeroCast, { socket: HeroCastSocket; shiftX: number; shiftY: number }>();

/** Keep the release on the weapon even when the target's projected hit center is behind it. */
export function heroWavePose(shot: Projectile): HeroWavePose | undefined {
  const cast = shot.kind === 'wave' ? shot.heroCast : undefined;
  if (!cast) return;
  let releasePoint = releaseSockets.get(cast);
  if (!releasePoint) {
    const socket = heroCastSocket(cast);
    const hand = heroVisualCastSocket(cast, socket);
    const origin = shot.heroWave?.jadeStage ? shot.heroWave.origin : socket;
    releasePoint = { socket, shiftX: hand.x - origin.x, shiftY: hand.y - origin.y };
    releaseSockets.set(cast, releasePoint);
  }
  const { socket, shiftX, shiftY } = releasePoint;
  const travel = shot.traveled ?? 0;
  const release = Math.min(72, Math.max(24, cast.targetDistance * .6));
  const clear = smooth((travel - release) / 66);
  // Keep the complete effect in front of its caster, including long frames and trails.
  const depthY = cast.y + 1 + (clear === 1 ? Math.max(0, shot.y - cast.projectileY) : 0);
  const outgoing = heroReleaseDirection(socket, shot);
  const blend = smooth(travel / release);
  // The brief hand-to-projectile blend is visual only; the hit path stays put.
  const dx = shiftX * (1 - blend), dy = shiftY * (1 - blend);
  if ((shot.heroWave && outgoing === shot) || clear === 1)
    return { x: shot.x + dx, y: shot.y + dy, dirX: shot.dirX, dirY: shot.dirY, depthY };
  let x = mix(socket.x + socket.dirX * travel, shot.x, blend);
  let y = mix(socket.y + socket.dirY * travel, shot.y, blend);
  const retreat = Math.min(0, (x - socket.x) * socket.dirX + (y - socket.y) * socket.dirY) * (1 - clear);
  x -= retreat * socket.dirX; y -= retreat * socket.dirY;
  const { dirX, dirY } = outgoing === shot ? turn(socket, shot, blend) : turn(socket, shot, clear);
  return { x: x + dx, y: y + dy, dirX, dirY, depthY };
}
