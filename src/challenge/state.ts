import { COMBAT_STEP, DAMAGE_NUMBER_TIME } from '../battle/combat/config.ts';
import { draftPlayerGenerals } from '../battle/combat/formation.ts';
import { hasActiveCoinDrops } from '../battle/combat/presentation.ts';
import type { SoldierSpawn } from '../battle/combat/model.ts';
import type { Action, Point } from '../battle/layout.ts';
import { heroAtPoint } from '../battle/hero-range-preview.ts';
import type { HeroSprite } from '../battle/catalog.ts';
import { ChallengeCombat } from './combat.ts';

type Phase = 'ready' | 'running' | 'paused' | 'won' | 'lost';

export class ChallengeState {
  phase: Phase = 'ready';
  combat: ChallengeCombat;
  readonly lineup: readonly SoldierSpawn[];
  readonly compactEffects = true;
  readonly eliteEnemyEffects = true;
  rangePreviewHeroId?: string;
  private accumulator = 0;
  private aftermath = 0;

  private readonly random: () => number;
  private readonly playerProgression: boolean;
  private readonly makeCombat: (lineup: readonly SoldierSpawn[], rng: () => number, progression: boolean) => ChallengeCombat;


  constructor(random = Math.random, playerProgression = false, bonusHeroes: readonly HeroSprite[] = [],
    makeCombat?: (lineup: readonly SoldierSpawn[], rng: () => number, progression: boolean) => ChallengeCombat,
    playerHeroPool?: readonly HeroSprite[]) {
    this.makeCombat = makeCombat ?? ((lineup, rng, progression) =>
      new ChallengeCombat(lineup, rng, progression, undefined, bonusHeroes, undefined, playerHeroPool));
    this.playerProgression = playerProgression;
    this.random = random;
    this.lineup = playerProgression ? [] : draftPlayerGenerals(random);
    this.combat = this.makeCombat(this.lineup, random, this.playerProgression);
  }

  get elapsed() { return this.combat.elapsed; }
  /** Fractional time since the last fixed combat step; keep it frozen while paused. */
  get combatFrameRemainder() {
    return this.phase === 'running' || this.phase === 'paused' ? this.accumulator : undefined;
  }
  get debrisTime() { return this.elapsed + this.aftermath; }
  get animating() { return this.phase === 'running' || (!!this.combat.result && (this.aftermath < Math.max(.75, DAMAGE_NUMBER_TIME) || hasActiveCoinDrops(this))); }

  inspectHeroRange(point: Point) {
    if (this.phase !== 'running') return false;
    const tapped = heroAtPoint(this.combat.soldiers, point)?.id;
    const next = tapped !== this.rangePreviewHeroId ? tapped : undefined;
    if (next === this.rangePreviewHeroId) return false;
    this.rangePreviewHeroId = next;
    return true;
  }

  action(action: Action) {
    if (this.phase === 'running') {
      if (action === 'pause') { this.rangePreviewHeroId = undefined; this.phase = 'paused'; return true; }
      return this.combat.actProgression('ally', action);
    }
    if ((this.phase === 'ready' && action === 'start') || (this.phase === 'paused' && action === 'resume')) {
      this.phase = 'running';
      return true;
    }
    const settled = !!this.combat.result;
    if ((action === 'reset' && (this.phase === 'paused' || settled)) || (action === 'retry' && settled)) {
      this.combat = this.makeCombat(this.lineup, this.random, this.playerProgression);
      this.accumulator = this.aftermath = 0;
      this.rangePreviewHeroId = undefined;
      this.phase = action === 'retry' ? 'running' : 'ready';
      return true;
    }
    return false;
  }

  advance(dt: number) {
    if (this.phase === 'running') {
      this.accumulator += Math.min(dt, .25);
      while (this.accumulator + 1e-8 >= COMBAT_STEP && !this.combat.result) {
        this.accumulator -= COMBAT_STEP;
        this.combat.step();
      }
      if (this.combat.result) this.phase = this.combat.result;
      if (this.rangePreviewHeroId && (this.combat.result ||
          !this.combat.soldiers.some(unit => unit.id === this.rangePreviewHeroId && unit.hp > 0))) this.rangePreviewHeroId = undefined;
    } else if (this.combat.result) this.aftermath += Math.min(dt, .25);
  }
}
