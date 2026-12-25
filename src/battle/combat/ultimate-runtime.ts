import { advanceCaoWaves, caoWavePoint } from './cao-cao-ultimate.ts';
import type { CaoWave } from './cao-cao-ultimate.ts';
import type { ARENA } from './config.ts';
import { applyDamage } from './damage.ts';
import { releaseHeroUltimates } from './hero-ultimate.ts';
import type { GuanYuTornado, HeroUltimateRules } from './hero-ultimate.ts';
import type { CombatBoard, Damage, HeroSkillInterceptor, Impact, ShellMiss, SoldierDeath } from './model.ts';
import { advanceZhouUltimates } from './zhou-yu-ultimate.ts';
import type { ZhouStrike } from './zhou-yu-ultimate.ts';

/** Kept on CombatCore as plain arrays for the shared presentation and snapshots. */
export type DetachedHeroUltimates = Readonly<{
  tornadoes: GuanYuTornado[];
  caoWaves: CaoWave[];
  zhouStrikes: ZhouStrike[];
}>;

type UltimateFrame = DetachedHeroUltimates & Readonly<{
  impacts: Impact[];
  deaths: SoldierDeath[];
  shellMisses: ShellMiss[];
}>;

export function interceptDetachedHeroUltimates({ tornadoes, caoWaves }: DetachedHeroUltimates,
  intercept: HeroSkillInterceptor, time: number) {
  for (let i = tornadoes.length - 1; i >= 0; i--) if (intercept('ally', tornadoes[i])) tornadoes.splice(i, 1);
  for (let i = caoWaves.length - 1; i >= 0; i--) if (intercept('ally', caoWavePoint(caoWaves[i], time))) caoWaves.splice(i, 1);
  // Zhou's released strike is intercepted at impact, not during this pass.
}

/** Resolve after ordinary damage: lethal damage on the release tick still cancels the cast. */
export function resolveHeroUltimates(board: CombatBoard, frame: UltimateFrame, rules: HeroUltimateRules | undefined,
  time: number, arena: typeof ARENA, random: () => number, intercept?: HeroSkillInterceptor, chargeHit?: (hit: Damage) => void) {
  const { tornadoes, caoWaves, zhouStrikes, impacts, deaths, shellMisses } = frame;
  if (rules) {
    const hits = releaseHeroUltimates(board, rules, time, arena, tornadoes, intercept, caoWaves, zhouStrikes);
    if (hits?.length) applyDamage(hits, impacts, deaths, shellMisses, time, random, chargeHit);
  }
  // Detached Cao and Zhou damage intentionally do not charge the next ultimate.
  if (caoWaves.length) {
    const hits = advanceCaoWaves(board, caoWaves, arena, time);
    if (hits.length) applyDamage(hits, impacts, deaths, shellMisses, time, random);
  }
  if (zhouStrikes.length) {
    const hits = advanceZhouUltimates(board, zhouStrikes, arena, time, intercept);
    if (hits.length) applyDamage(hits, impacts, deaths, shellMisses, time, random);
  }
}

export function clearDetachedHeroUltimates({ caoWaves, zhouStrikes }: DetachedHeroUltimates) {
  caoWaves.length = 0;
  zhouStrikes.length = 0;
}
