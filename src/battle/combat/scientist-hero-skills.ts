import type { ARENA } from './config.ts';
import type { Damage, HeroSkillInterceptor, Soldier } from './model.ts';
import type { BattleRoster } from './roster.ts';
import { ScientistBlink } from './scientist-blink.ts';
import { ScientistCrush } from './scientist-crush.ts';

/** The cured general has only the doctor's two skills, in every mode using CombatCore. */
export class ScientistHeroSkills {
  private readonly actors = new Map<Soldier, { blink: ScientistBlink; crush: ScientistCrush }>();

  get visuals() { return this.actors.size ? Array.from(this.actors.values(), ({ crush }) => crush) : undefined; }

  prepare(roster: BattleRoster, time: number, arena: typeof ARENA) {
    for (const unit of roster.scientistRecruits) {
      if (!unit.hp || unit.entry || unit.storyBossForm) continue;
      let skills = this.actors.get(unit);
      if (!skills) {
        skills = { blink: new ScientistBlink(), crush: new ScientistCrush() };
        skills.blink.beginForm(time); skills.crush.beginForm(time);
        this.actors.set(unit, skills);
      }
      if (!unit.scientistCrush) skills.blink.prepare(unit, time, roster, arena);
      if (!unit.scientistCast) skills.crush.prepare(unit, time, roster);
    }
  }

  advance(roster: BattleRoster, time: number, damage: Damage[], intercept?: HeroSkillInterceptor) {
    for (const [unit, { blink, crush }] of this.actors) {
      if (!unit.hp) { unit.scientistCast = undefined; unit.scientistCrush = undefined; }
      crush.advance(damage, time, roster, intercept);
      const strike = blink.strike(unit, time, roster, intercept);
      if (strike) damage.push(strike);
      if (!unit.hp && !crush.flight && !crush.burst) this.actors.delete(unit);
    }
  }

  clear() {
    for (const unit of this.actors.keys()) { unit.scientistCast = undefined; unit.scientistCrush = undefined; }
    this.actors.clear();
  }
}
