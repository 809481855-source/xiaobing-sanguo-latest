import type { HeroSprite } from '../catalog.ts';
import { makeGuanSpin, updateGuanSpin } from './guan-yu-ultimate.ts';
import type { GuanSpin } from './guan-yu-ultimate.ts';
import { ARENA, COMBAT_STEP } from './config.ts';
import { canAutoTarget } from './auto-target.ts';
import { aimCaoUltimate, CAO_ULTIMATE, caoHardControlled, makeCaoWave } from './cao-cao-ultimate.ts';
import type { CaoAim, CaoWave } from './cao-cao-ultimate.ts';
import type { CombatBoard, Damage, HeroSkillInterceptor, Soldier } from './model.ts';
import { aimZhugeUltimate, updateZhugeUltimate, ZHUGE_ULTIMATE } from './zhuge-liang-ultimate.ts';
import type { ZhugeAim } from './zhuge-liang-ultimate.ts';
import { aimZhouUltimate, launchZhouUltimate, ZHOU_ULTIMATE } from './zhou-yu-ultimate.ts';
import type { ZhouAim, ZhouStrike } from './zhou-yu-ultimate.ts';
import { towerThreats } from './tower-defense.ts';

export type HeroUltimateState = {
  hits: number;
  readonly required: number; // Legacy snapshot fields; hits never govern cooldown.
  readonly cooldownSeconds?: number;
  cooldownReadyAt?: number;
  cast?: Readonly<{ startedAt: number; releaseAt: number; cao?: CaoAim; zhuge?: ZhugeAim; zhou?: ZhouAim; guan?: GuanSpin }>;
};

type ReleaseContext = Readonly<{ board: CombatBoard; arena: typeof ARENA; time: number; damage: Damage[]; tornadoes: GuanYuTornado[]; caoWaves: CaoWave[]; zhouStrikes: ZhouStrike[]; cast: NonNullable<HeroUltimateState['cast']> }>;
export type HeroUltimateRules = Readonly<Partial<Record<HeroSprite, Readonly<{
  hitsToReady: number; // Retained for legacy custom rule fixtures.
  cooldownSeconds?: number;
  chargeSeconds: number;
  actorSpin?: boolean;
  release: (unit: Soldier, context: ReleaseContext) => void;
}>>>>;

// Provisional damage and movement tuning, not a final balance decision.
export const GUAN_YU_TORNADO = { duration: 6, fadeSeconds: .2, speed: 210, radius: 62, damage: 50, hitInterval: .5 } as const;
export type GuanYuTornado = { x: number; y: number; originX: number; originY: number; sourceHeroId: string; startedAt: number; updatedAt: number; direction: 1 | -1; vx?: number; vy?: number; steerAt?: number; hitAt: Map<string, number> };
export const ZHOU_ULTIMATE_RULE: NonNullable<HeroUltimateRules['hero-zhou-yu']> = { hitsToReady: ZHOU_ULTIMATE.hitsToReady, cooldownSeconds: 12, chargeSeconds: ZHOU_ULTIMATE.charge, release:(unit,{time,zhouStrikes,cast})=>{
    if (!cast.zhou) return;
    const strike=launchZhouUltimate(unit,cast.zhou,time);
    zhouStrikes.push(strike);
    unit.readyAt=Math.max(unit.readyAt,strike.impactAt+ZHOU_ULTIMATE.recovery);
  } };

export const HERO_ULTIMATE_RULES: HeroUltimateRules = {
  'hero-zhou-yu': ZHOU_ULTIMATE_RULE,
  'hero-cao-cao': { hitsToReady: CAO_ULTIMATE.hitsToReady, cooldownSeconds: 10, chargeSeconds: CAO_ULTIMATE.charge, release: (unit, { board, arena, time, caoWaves, cast }) => {
    caoWaves.push(makeCaoWave(unit, cast.cao ?? aimCaoUltimate(board, unit, arena), time));
    unit.readyAt = Math.max(unit.readyAt, time + CAO_ULTIMATE.recovery);
  } },
  'hero-zhuge-liang': { hitsToReady: ZHUGE_ULTIMATE.hitsToReady, cooldownSeconds: 11, chargeSeconds: ZHUGE_ULTIMATE.transform, release: () => {} },
  'hero-guan-yu': { hitsToReady: 8, cooldownSeconds: 15, chargeSeconds: 1, actorSpin: true, release: () => {} },
};

/** Wander independently, randomly seeking eligible enemies and reflecting on all arena edges. */
export function advanceGuanYuTornadoes(board: CombatBoard, tornadoes: GuanYuTornado[], time: number, arena: typeof ARENA, random: () => number = Math.random): Damage[] {
  const hits: Damage[] = [], cfg = GUAN_YU_TORNADO;
  for (let i = tornadoes.length - 1; i >= 0; i--) {
    const wind = tornadoes[i], end = Math.min(time, wind.startedAt + cfg.duration);
    if (wind.updatedAt + 1e-8 >= wind.startedAt + cfg.duration) {
      if (time + 1e-8 >= wind.startedAt + cfg.duration + cfg.fadeSeconds) tornadoes.splice(i, 1);
      continue;
    }
    const eligible = board.teams.enemy.filter(u => u.hp && !u.airborne && (!u.entry || (u.x >= arena.left && u.x <= arena.right && u.y >= arena.top && u.y <= arena.bottom)));
    const threats = towerThreats(board, 'ally', arena).filter(u => eligible.includes(u));
    const lockable = eligible.filter(canAutoTarget);
    const troops = lockable.filter(u => !u.hero), candidates = threats.length ? threats : troops.length ? troops : lockable;
    // Substeps preserve swept contacts across long updates and reflections.
    while (wind.updatedAt + 1e-8 < end) {
      const now = wind.updatedAt;
      if (wind.steerAt === undefined || now + 1e-8 >= wind.steerAt) {
        const target = candidates.length ? candidates[Math.min(candidates.length - 1, Math.floor(random() * candidates.length))] : undefined;
        const distance = target ? Math.hypot(target.x - wind.x, target.y - wind.y) : 0;
        const angle = distance > cfg.radius ? Math.atan2(target!.y - wind.y, target!.x - wind.x) + (random() - .5) * Math.PI * .8 : random() * Math.PI * 2;
        wind.vx = Math.cos(angle) * cfg.speed; wind.vy = Math.sin(angle) * cfg.speed;
        wind.steerAt = now + .65 + random() * .45;
      }
      const dt = Math.min(1 / 60, end - now, wind.steerAt - now);
      const x0 = wind.x, y0 = wind.y;
      wind.x += wind.vx! * dt; wind.y += wind.vy! * dt;
      if (wind.x > arena.right) { wind.x = 2 * arena.right - wind.x; wind.vx = -Math.abs(wind.vx!); }
      if (wind.x < arena.left) { wind.x = 2 * arena.left - wind.x; wind.vx = Math.abs(wind.vx!); }
      if (wind.y > arena.bottom) { wind.y = 2 * arena.bottom - wind.y; wind.vy = -Math.abs(wind.vy!); }
      if (wind.y < arena.top) { wind.y = 2 * arena.top - wind.y; wind.vy = Math.abs(wind.vy!); }
      wind.direction = wind.vx! < 0 ? -1 : 1;
      const dx = wind.x-x0, dy = wind.y-y0, len = dx*dx+dy*dy, hitTime = now + dt;
      for (const unit of eligible) {
        if (hitTime - (wind.hitAt.get(unit.id) ?? -Infinity) + 1e-8 < cfg.hitInterval) continue;
        const t = len ? Math.max(0, Math.min(1, ((unit.x-x0)*dx+(unit.y-y0)*dy)/len)) : 0;
        if ((unit.x-x0-dx*t)**2 + (unit.y-y0-dy*t)**2 > (cfg.radius+unit.radius)**2) continue;
        wind.hitAt.set(unit.id, hitTime);
        const rx = unit.x - (x0 + dx * t), ry = unit.y - (y0 + dy * t), length = Math.hypot(rx, ry);
        const direction = length > 1e-6 ? { dirX: rx / length, dirY: ry / length } : { dirX: wind.vx! / cfg.speed, dirY: wind.vy! / cfg.speed };
        hits.push({ target: unit, kind: 'wave', team: 'ally', amount: cfg.damage, sourceHeroId: wind.sourceHeroId,
          style: 'jade', direction, knockback: direction, knockup: true, skillMark: 'area' });
      }
      wind.updatedAt = hitTime;
    }
  }
  return hits;
}

/** Readiness uses combat time, so pause never advances a cooldown. */
export function heroUltimateReady(energy: HeroUltimateState | undefined, time: number): boolean {
  return !!energy && !energy.cast && energy.cooldownReadyAt !== undefined && time + 1e-8 >= energy.cooldownReadyAt;
}

/** Start the first cooldown when the hero has entered, not during the entry animation. */
export function initHeroUltimates(board: CombatBoard, rules: HeroUltimateRules, time: number) {
  for (const unit of board.teams.ally) {
    if (!unit.hero || !unit.hp || unit.entry || unit.heroUltimate) continue;
    const rule = rules[unit.hero];
    if (rule) {
      const cooldownSeconds = rule.cooldownSeconds ?? 15;
      const entered = Math.max(unit.enteredAt ?? time, time - COMBAT_STEP);
      unit.heroUltimate = { hits: 0, required: rule.hitsToReady, cooldownSeconds, cooldownReadyAt: entered + cooldownSeconds };
    }
  }
}

export function startHeroUltimate(board: CombatBoard, rules: HeroUltimateRules, heroId: string, time: number, arena = ARENA) {
  const unit = board.entities.get(heroId);
  if (unit?.kind !== 'soldier' || unit.team !== 'ally' || !unit.hero || !unit.hp || unit.entry) return false;
  const rule = rules[unit.hero], energy = unit.heroUltimate;
  if (!rule || !energy || !heroUltimateReady(energy, time)) return false;
  const cao = unit.hero === 'hero-cao-cao' ? aimCaoUltimate(board, unit, arena) : undefined;
  const zhuge = unit.hero === 'hero-zhuge-liang' ? aimZhugeUltimate(board, unit, arena) : undefined;
  const zhou = unit.hero === 'hero-zhou-yu' ? aimZhouUltimate(board, unit, arena) : undefined;
  if ((cao || zhuge || zhou) && caoHardControlled(unit, time)) return false;
  energy.hits = 0;
  energy.cooldownReadyAt = time + (energy.cooldownSeconds ?? rule.cooldownSeconds ?? 15);
  energy.cast = { startedAt: time, releaseAt: time + rule.chargeSeconds, ...(cao && { cao }), ...(zhuge && { zhuge }), ...(zhou && { zhou }), ...(rule.actorSpin && { guan: makeGuanSpin(unit, time + rule.chargeSeconds) }) };
  unit.swingAt = undefined;
  unit.thunderCast = undefined;
  unit.thunderRecoverUntil = undefined;
  unit.strikeUntil = time;
  unit.mode = 'idle';
  return true;
}

/** Runs after incoming damage, so a hero killed on the release step cannot fire. */
export function releaseHeroUltimates(board: CombatBoard, rules: HeroUltimateRules, time: number, arena: typeof ARENA, tornadoes: GuanYuTornado[] = [], intercept?: HeroSkillInterceptor, caoWaves: CaoWave[] = [], zhouStrikes: ZhouStrike[] = []) {
  let damage: Damage[] | undefined;
  for (const unit of board.teams.ally) {
    const energy = unit.heroUltimate;
    const cast = energy?.cast;
    if (!unit.hp || !unit.hero || !energy || !cast) continue;
    if (cast.guan) {
      const update = updateGuanSpin(board, unit, cast.guan, time, arena);
      if (update.damage.length) (damage ??= []).push(...update.damage);
      if (!update.active) energy.cast = undefined;
      continue;
    }
    if (cast.zhuge) {
      const update = updateZhugeUltimate(board, unit, cast.zhuge, cast.startedAt, time, arena, intercept);
      if (update.damage?.length) (damage ??= []).push(...update.damage);
      if (!update.active) energy.cast = undefined;
      continue;
    }
    if ((cast.cao || cast.zhou) && caoHardControlled(unit, time)) { energy.cast = undefined; continue; }
    if (time + 1e-8 < cast.releaseAt) continue;
    energy.cast = undefined;
    if (intercept?.(unit.team, cast.zhou?.origin ?? { x: unit.x, y: unit.y - 52 })) continue;
    const rule = rules[unit.hero];
    if (rule) rule.release(unit, { board, time, arena, tornadoes, caoWaves, zhouStrikes, cast, damage: damage ??= [] });
  }
  return damage;
}

