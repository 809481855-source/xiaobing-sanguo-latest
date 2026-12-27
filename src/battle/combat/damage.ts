import { TORNADO_REACTION } from './config.ts';
import { aboveGround, airborneLift } from './airborne.ts';
import { CART_DROP_PARTS } from '../catalog.ts';
import { isHeroAttackStyle } from './attack-style.ts';
import { ORDER_SHIELD } from './level.ts';
import { DAMAGE_NUMBER_TIME, ELITE_RECRUIT, HP_LOSS_DRAIN, HP_LOSS_HOLD, TROOP_HEALTH_BAR_TIME } from './config.ts';
import type { Cart, Damage, Impact, ShellMiss, Soldier, SoldierDeath, Target } from './model.ts';

export function hitY(target: Target) {
  if (target.kind === 'cart') return target.y - 33;
  const offset = target.recruitedAt === undefined ? 37 : 19;
  return target.y - offset * (target.elite ? ELITE_RECRUIT.scale : 1);
}

/** Story bosses share the troop bar; a recruited hero keeps the usual hero bar. */
export function usesTroopHealthBar(unit: Pick<Soldier, 'hero' | 'storyBossForm'>) {
  return !unit.hero || !!unit.storyBossForm;
}

export function trailingTroopHp(unit: Pick<Target, 'hp' | 'hpLoss'>, time: number) {
  if (!unit.hpLoss) return unit.hp;
  const p = Math.max(0, Math.min(1, (time - unit.hpLoss.at - HP_LOSS_HOLD) / HP_LOSS_DRAIN));
  return unit.hp + Math.max(0, unit.hpLoss.from - unit.hp) * (1 - p);
}

function shedCartParts(cart: Cart, time: number, random: () => number) {
  const parts = CART_DROP_PARTS[cart.team];
  // Space the drops across the health bar, so a big hit can release several at once.
  const count = Math.min(parts.length, Math.floor((cart.maxHp - cart.hp) * (parts.length + 1) / cart.maxHp));
  if (cart.debris.length >= count) return;
  const attached = parts.filter(sprite => !cart.debris.some(part => part.sprite === sprite));
  while (cart.debris.length < count) {
    const [sprite] = attached.splice(Math.floor(random() * attached.length), 1);
    cart.debris.push({ sprite, at: time });
  }
}

// Freeze a lane at impact time so older popups expiring cannot move newer ones.
function nextNumberLane(impacts: readonly Impact[], targetId: string, time: number) {
  const occupied = new Set<number>();
  for (const hit of impacts) {
    if (hit.targetId === targetId && time < hit.at + DAMAGE_NUMBER_TIME) occupied.add(hit.numberLane ?? 0);
  }
  let lane = 0;
  while (occupied.has(lane)) lane++;
  return lane;
}

/** Damage before capping at current HP; also used to forecast contacts in a single step. */
export function damageAfterDefense({ target, amount, kind, canHitAir }: Damage, time: number) {
  // A challenge airdrop is not on the combat plane until its feet reach the field.
  if (target.kind === 'soldier' && target.entry?.airdrop) return 0;
  if (target.kind === 'soldier' && aboveGround(target) && kind === 'melee' && !canHitAir) return 0;
  const reduced = target.kind === 'soldier' && time < (target.shieldUntil ?? 0) ? Math.ceil(amount * (1 - ORDER_SHIELD.reduction) - 1e-8) : amount;
  return target.kind === 'soldier' && reduced > 0 && (target.heroLevel ?? 1) > 1
    ? Math.max(1, Math.ceil(reduced * (1 - .08 * ((target.heroLevel ?? 1) - 1)) - 1e-8)) : reduced;
}

export function applyDamage(damage: readonly Damage[], impacts: Impact[], deaths: SoldierDeath[], misses: ShellMiss[], time: number, random: () => number, onApplied?: (hit: Damage) => void) {
  // Resolve after both teams' actions so simultaneous lethal attacks can trade.
  for (const hit of damage) {
    const { target, kind, team, style, direction, landing, knockback, knockup, shellTint, skillMark, sourceHeroId, caoUltimate, zhugeUltimate, zhouUltimate, brawlerPunch, groundShatter, demonLubuImpact } = hit;
    const applied = Math.min(target.hp, damageAfterDefense(hit, time));
    const visual = shellTint ? { shellTint } : undefined;
    if (applied <= 0) {
      // An earlier hit in this same step may have finished the target.
      if (landing && direction) misses.push({ ...landing, kind: 'shell', team, direction, at: time, ...visual });
      continue;
    }
    const troopBar = target.kind === 'soldier' && usesTroopHealthBar(target);
    target.hpLoss = { from: target.hp, at: time };
    target.hp -= applied;
    onApplied?.(hit);
    if (target.kind === 'cart') shedCartParts(target, time, random);
    else if (troopBar && target.hp > 0) target.healthBarUntil = time + TROOP_HEALTH_BAR_TIME;
    if (target.kind === 'soldier' && knockback && !target.anchored && !target.storyBossForm && (!target.hero || knockup)) {
      target.knockback = { ...knockback, at: time, ...(knockup && TORNADO_REACTION) };
      if (target.entry) { target.entry = undefined; target.enteredAt = time; }
      target.swingAt = undefined;
      target.charge = undefined;
      if (knockup) target.readyAt = Math.max(target.readyAt, time + TORNADO_REACTION.duration);
      target.strikeUntil = time;
      target.mode = 'idle';
    }
    // Use the established signature-hit classification for the critical artwork; no new damage multiplier.
    const critical = (kind === 'melee' || kind === 'wave') && isHeroAttackStyle(style);
    const lift = target.kind === 'soldier' ? airborneLift(target, time) : 0;
    impacts.push({ x: target.x, y: hitY(target), kind, target: target.kind, targetId: target.id, team, damage: applied, at: time, numberLane: nextNumberLane(impacts, target.id, time), style,
      ...(lift && { visualLift: lift }), ...(critical && { critical }), ...(knockup && { tornado: true }), ...(direction && { direction, groundY: target.y }), ...landing, ...visual, ...(caoUltimate && { caoUltimate }), ...(zhugeUltimate && { zhugeUltimate }), ...(zhouUltimate && { zhouUltimate }), ...(brawlerPunch && { brawlerPunch }), ...(groundShatter && { groundShatter }), ...(demonLubuImpact && { demonLubuImpact }), ...(skillMark && { skillMark }) });
    if (!target.hp) {
      if (target.kind === 'soldier') {
        if (!target.hero || target.storyBossForm) deaths.push({ id: target.id, x: target.x, y: target.y, at: time, team: target.team, killer: team,
          ...(sourceHeroId && { killerHeroId: sourceHeroId }) });
        if (target.heroUltimate) target.heroUltimate = undefined;
        target.fallAt = time;
        target.charge = undefined;
        target.mode = 'fallen';
        target.targetId = undefined;
        target.swingAt = undefined;
      } else if (target.cannon) target.cannon.aim = undefined;
    }
  }
}
