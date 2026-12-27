import { canAutoTarget } from './auto-target.ts';
import { GENERAL_SLOTS } from '../catalog.ts';
import type { CombatBoard, Damage, Soldier } from './model.ts';
import type { ARENA } from './config.ts';
import { towerThreats } from './tower-defense.ts';

// Six-second spin and per-contact damage are unchanged; contacts repeat twice as often.
export const GUAN_SPIN = { duration: 6, speed: 210, returnSpeed: 360, radius: 100, damage: 50, hitInterval: .25 } as const;
export type GuanSpin = {
  startedAt: number; updatedAt: number; homeX: number; homeY: number;
  nextSteerAt: number; vx: number; vy: number; hitAt: Map<string, number>;
};
export function makeGuanSpin(unit: Soldier, releaseAt: number): GuanSpin {
  const slot = GENERAL_SLOTS.find(s => s.id === unit.id && s.team === unit.team);
  return { startedAt: releaseAt, updatedAt: releaseAt, homeX: slot?.x ?? unit.x, homeY: slot?.y ?? unit.y,
    nextSteerAt: releaseAt, vx: 0, vy: 0, hitAt: new Map() };
}
/** Advance the actual hero, not an independent projectile. Runs on combat time. */
export function updateGuanSpin(board: CombatBoard, unit: Soldier, spin: GuanSpin, time: number, arena: typeof ARENA): { active: boolean; damage: Damage[] } {
  const hits: Damage[] = [], end = spin.startedAt + GUAN_SPIN.duration;
  if (time < spin.startedAt) return { active: true, damage: hits };
  const enemyTeam = unit.team === 'ally' ? 'enemy' : 'ally';
  while (spin.updatedAt + 1e-8 < time) {
    const now = spin.updatedAt, activeAttack = now + 1e-8 < end;
    const dt = Math.min(1 / 60, time - now, activeAttack ? end - now : Infinity);
    if (dt <= 0) break;
    if (!activeAttack) {
      const dx = spin.homeX - unit.x, dy = spin.homeY - unit.y, dist = Math.hypot(dx, dy);
      if (dist <= GUAN_SPIN.returnSpeed * dt + 1e-8) {
        unit.x = spin.homeX; unit.y = spin.homeY; spin.updatedAt = now + dt;
        unit.readyAt = Math.min(unit.readyAt, spin.updatedAt); unit.mode = 'idle';
        return { active: false, damage: hits };
      }
      unit.x += dx / dist * GUAN_SPIN.returnSpeed * dt; unit.y += dy / dist * GUAN_SPIN.returnSpeed * dt;
      spin.updatedAt = now + dt; continue;
    }
    const eligible = board.teams[enemyTeam].filter(u => u.hp && !u.airborne && (!u.entry || (u.x >= arena.left && u.x <= arena.right && u.y >= arena.top && u.y <= arena.bottom)));
    if (now + 1e-8 >= spin.nextSteerAt) {
      const threats = towerThreats(board, unit.team, arena).filter(u => eligible.includes(u));
      const lockable = eligible.filter(canAutoTarget);
      const troops = lockable.filter(u => !u.hero), candidates = threats.length ? threats : troops.length ? troops : lockable;
      const target = candidates.length ? candidates[Math.floor((now - spin.startedAt) / .42) % candidates.length] : undefined;
      let dx = target ? target.x - unit.x : Math.cos((now-spin.startedAt)*2), dy = target ? target.y-unit.y : Math.sin((now-spin.startedAt)*2);
      if (target && Math.hypot(dx, dy) < GUAN_SPIN.radius * .75) { const d = dx; dx = -dy; dy = d; }
      const d = Math.hypot(dx, dy) || 1;
      spin.vx = dx / d * GUAN_SPIN.speed; spin.vy = dy / d * GUAN_SPIN.speed; spin.nextSteerAt = now + .42;
    }
    const x0 = unit.x, y0 = unit.y;
    unit.x = Math.max(arena.left, Math.min(arena.right, x0 + spin.vx * dt));
    unit.y = Math.max(arena.top, Math.min(arena.bottom, y0 + spin.vy * dt));
    const dx = unit.x-x0, dy = unit.y-y0, length2 = dx*dx+dy*dy, hitTime = now+dt;
    for (const enemy of eligible) {
      if (hitTime-(spin.hitAt.get(enemy.id) ?? -Infinity)+1e-8 < GUAN_SPIN.hitInterval) continue;
      const q = length2 ? Math.max(0,Math.min(1,((enemy.x-x0)*dx+(enemy.y-y0)*dy)/length2)) : 0;
      const rx = enemy.x-x0-dx*q, ry = enemy.y-y0-dy*q;
      if (rx*rx+ry*ry > (GUAN_SPIN.radius+enemy.radius)**2) continue;
      spin.hitAt.set(enemy.id,hitTime); const d = Math.hypot(rx,ry) || 1, direction = {dirX:rx/d,dirY:ry/d};
      hits.push({ target:enemy, kind:'wave', team:unit.team, amount:GUAN_SPIN.damage, sourceHeroId:unit.id,
        style:'jade', direction, ...(!enemy.hero && !enemy.storyBossForm ? { knockback:direction, knockup:true } : {}), skillMark:'area' });
    }
    spin.updatedAt = hitTime;
  }
  return { active: true, damage: hits };
}
