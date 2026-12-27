import { trailingTroopHp } from './combat/damage.ts';
import { heroCueLife } from './combat/hero-projectile.ts';
import { COIN_TIME, CART_DEBRIS_TIME, COMBAT_STEP, MUZZLE_SMOKE_TIME, SHELL_IMPACT_TIME, TROOP_FALL_TIME } from './combat/config.ts';
import { FIELD_ORDERS, ORDER_VOLLEY } from './combat/level.ts';
import { LORD_HEAL_FX_TIME } from './lord-skill-fx.ts';
import { COMMAND_FX_TIME, PROJECTILE_FADE_TIME, SWING_FX_TIME } from './combat/attack-style.ts';
import type { HeroSprite, Team } from './catalog.ts';
import { chooseBotAction, matchVersusBot } from './combat/versus-bots.ts';
import type { VersusBot } from './combat/versus-bots.ts';
import { createBattleFormation } from './combat/formation.ts';
import { CombatSimulation } from './combat/simulation.ts';
import { hasActiveCoinDrops, impactPresentationTime } from './combat/presentation.ts';
import type { Formation } from './combat/simulation.ts';
import { SLOT_ACTIONS } from './layout.ts';
import type { Action, Phase } from './layout.ts';

const VERSUS_BOT_NAMES = [
  '糯米小将', '城南阿策', '七里听风', '村口小铁匠',
  '江东一条鱼', '半盏青茶', '橘子不加糖', '北巷阿宁',
  '关外旅人', '小团子打野', '青禾小队长', '云渡长安',
  '山风有信', '不慌慢慢来', '今天不空枪', '西凉一阵风',
];

function pickBotName(previous?: string) {
  // Presentation randomness must not consume the seeded combat RNG.
  const names = VERSUS_BOT_NAMES.filter(name => name !== previous);
  return names[Math.floor(Math.random() * names.length)];
}

export class BattleState {
  phase: Phase = 'ready';
  combat: CombatSimulation;
  selectedSlot?: number;
  private formation: Formation;
  private bot?: VersusBot;
  private nextBotThinkAt = 0;
  private accumulator = 0;
  private debrisAfterBattle = 0;
  private opponentName = pickBotName();
  private readonly createRandom: () => () => number;

  constructor(formation?: Formation, createRandom = () => Math.random, playerProgression = false,
    bonusHeroes: readonly HeroSprite[] = [], playerHeroPool?: readonly HeroSprite[]) {
    if (!formation && playerProgression) this.bot = matchVersusBot(createRandom());
    this.formation = formation ?? createBattleFormation(createRandom(), null, playerProgression, bonusHeroes, playerHeroPool);
    this.createRandom = createRandom;
    this.combat = this.emptyField();
  }

  private emptyField() {
    const { carts, playerProgression, enemyProgression, bonusHeroes, playerHeroPool } = this.formation;
    return new CombatSimulation({ carts, soldiers: [], playerProgression, enemyProgression, bonusHeroes, playerHeroPool });
  }

  get opponent() { return this.bot; }

  private startMatch() {
    this.combat = new CombatSimulation(this.formation, this.createRandom());
    this.nextBotThinkAt = this.bot?.thinkEvery ?? 0;
  }

  private rematch() {
    if (!this.bot) return;
    this.bot = matchVersusBot(this.createRandom(), this.bot);
  }

  actForTeam(team: Team, action: Action) {
    return this.phase === 'running' && this.combat.actProgression(team, action);
  }

  private driveOpponent() {
    const side = this.combat.progressions.enemy;
    if (!this.bot || !side || this.combat.deploying || this.elapsed < this.nextBotThinkAt) return;
    this.nextBotThinkAt = this.elapsed + this.bot.thinkEvery;
    const action = chooseBotAction(this.bot, side);
    if (action) this.actForTeam('enemy', action);
  }

  get enemyNickname() { return this.bot?.name ?? this.opponentName; }
  get level() { return this.formation.level; }
  get compactEffects() { return !!this.level; }
  get elapsed() { return this.combat.elapsed; }
  /** Fractional time since the last fixed combat step; keep it frozen while paused. */
  get combatFrameRemainder() {
    return this.phase === 'running' || this.phase === 'paused' ? this.accumulator : undefined;
  }
  get debrisTime() { return this.elapsed + this.debrisAfterBattle; }
  get animating() {
    if (this.phase === 'running') return true;
    if (!this.combat.result) return false;
    const now = this.debrisTime;
    return Object.values(this.combat.carts).some(cart => trailingTroopHp(cart, now) > cart.hp) ||
      this.combat.soldiers.some(unit => trailingTroopHp(unit, now) > unit.hp) ||
      (this.combat.projectiles.length > 0 && now < this.elapsed + PROJECTILE_FADE_TIME) ||
      Object.values(this.combat.carts).some(cart => cart.debris.some(part => now < part.at + CART_DEBRIS_TIME) ||
        (cart.cannon?.flash !== undefined && now < cart.cannon.flash.at + MUZZLE_SMOKE_TIME)) ||
      Object.values(this.combat.commanders ?? {}).some(commander => {
        const order = commander.lord ? commander.wave : commander.skill;
        const heal = commander.lord?.heal;
        return (order && now < order.at + COMMAND_FX_TIME) || (heal && now < heal.at + LORD_HEAL_FX_TIME);
      }) ||
      this.combat.heroSkillCues.some(cue => now < cue.at + heroCueLife(cue)) ||
      this.combat.impacts.some(hit => now < hit.at + impactPresentationTime(hit)) ||
      this.combat.shellMisses.some(miss => now < miss.at + SHELL_IMPACT_TIME) ||
      (this.combat.orderVolley?.resolved === true && now < this.combat.orderVolley.fireAt + ORDER_VOLLEY.visualTime) ||
      this.combat.swings.some(swing => now < swing.at + SWING_FX_TIME) ||
      this.combat.soldiers.some(unit => !unit.hero && unit.fallAt !== undefined && now < unit.fallAt + TROOP_FALL_TIME) ||
      this.combat.soldiers.some(unit => unit.hp > 0 && now < (unit.healthBarUntil ?? 0)) ||
      hasActiveCoinDrops(this);
  }
  get alliedGenerals() { return this.formation.soldiers.filter(unit => unit.team === 'ally'); }
  get canArrange() { return !this.formation.playerProgression && this.alliedGenerals.length === SLOT_ACTIONS.length; }

  private selectSlot(index: number) {
    const selected = this.selectedSlot;
    if (selected === undefined) { this.selectedSlot = index; return; }
    this.selectedSlot = undefined;
    if (selected === index) return;
    const roster = this.alliedGenerals;
    const first = roster[selected], second = roster[index];
    if (!first || !second) return;
    const place = (fighter: typeof first, slot: typeof first) => ({ ...fighter, id: slot.id, x: slot.x, y: slot.y });
    this.formation = {
      ...this.formation,
      soldiers: this.formation.soldiers.map(unit => unit === first ? place(second, first) : unit === second ? place(first, second) : unit),
    };
  }

  action(action: Action) {
    if (action !== 'pause' && this.actForTeam('ally', action)) return true;
    if (this.phase === 'tactics') {
      const choice = FIELD_ORDERS.find(order => action === `order-${order.id}`);
      if (choice && this.combat.chooseOrder(choice.id)) this.phase = 'running';
      return;
    }
    if (this.phase === 'arranging') {
      if (action === 'confirm') {
        this.phase = 'ready';
        this.selectedSlot = undefined;
      } else {
        const slot = SLOT_ACTIONS.findIndex(candidate => candidate === action);
        if (slot >= 0) this.selectSlot(slot);
      }
      return;
    }
    if (action === 'arrange' && this.phase === 'ready' && this.canArrange) {
      this.phase = 'arranging';
      return;
    }
    if (action === 'pause' && this.phase === 'running') this.phase = 'paused';
    if (action === 'resume' && this.phase === 'paused') this.phase = 'running';
    if (action === 'start' && this.phase === 'ready') {
      this.startMatch();
      this.phase = 'running';
    }
    const settled = this.phase === 'won' || this.phase === 'lost' || this.phase === 'draw';
    if ((action === 'reset' && (this.phase === 'paused' || settled)) || (action === 'retry' && settled)) {
      if (this.bot) this.rematch();
      else this.opponentName = pickBotName(this.opponentName);
      this.phase = action === 'retry' ? 'running' : 'ready';
      if (action === 'retry') this.startMatch();
      else this.combat = this.emptyField();
      this.accumulator = 0;
      this.debrisAfterBattle = 0;
    }
  }

  advance(dt: number) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    if (this.phase !== 'running') {
      // Let the final hit's debris land without advancing combat or the timer.
      if (this.combat.result && this.phase !== 'paused') this.debrisAfterBattle = Math.min(Math.max(COIN_TIME, CART_DEBRIS_TIME, SHELL_IMPACT_TIME), this.debrisAfterBattle + dt);
      return;
    }
    this.accumulator += Math.min(dt, .25);
    while (this.accumulator + 1e-9 >= COMBAT_STEP) {
      this.accumulator = Math.max(0, this.accumulator - COMBAT_STEP);
      this.combat.step();
      if (this.combat.result) { this.phase = this.combat.result; break; }
      if (this.combat.orderReady) { this.phase = 'tactics'; this.accumulator = 0; break; }
      this.driveOpponent();
    }
  }
}
