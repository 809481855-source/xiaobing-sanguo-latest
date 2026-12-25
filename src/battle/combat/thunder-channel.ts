import { ARENA, STRIKE_TIME } from './config.ts';
import { canAutoTarget } from './auto-target.ts';
import { damageAfterDefense, hitY } from './damage.ts';
import { heroCastSocket, heroReleaseDirection, heroVisualCastSocket } from './hero-skill-origin.ts';
import { inHeroAttackRange } from './hero-attack-range.ts';
import { heroDirection, THUNDER_CHANNEL } from './hero-skill-rules.ts';
import type { CombatBoard, Damage, HeroSkillCue, Soldier, Target } from './model.ts';
import { distance2, inHeroSkillField } from './targeting.ts';

const EPSILON = 1e-8;
const endpoint = (target: Target) => ({ x: target.x, y: hitY(target) });
const hopReach2 = THUNDER_CHANNEL.hopReach ** 2;
const inHop = (from: Target, to: Target) => distance2(endpoint(from), endpoint(to)) <= hopReach2;

export function startThunderChannel(unit: Soldier, target: Target, time: number) {
  const until = time + THUNDER_CHANNEL.duration;
  unit.thunderCast = { startedAt: time, until, nextPulseAt: time, targets: [target.id] };
  unit.readyAt = until + THUNDER_CHANNEL.cooldown;
}

/** Choose a single, non-repeating route. Fill with troops first, then generals;
 * a cart is only eligible when there are no living enemy units. */
function planChain(board: CombatBoard, unit: Soldier, arena: typeof ARENA, previous: string | undefined, live: (target: Target) => boolean) {
  const enemy = unit.team === 'ally' ? 'enemy' : 'ally';
  const enemies = board.teams[enemy].filter(live);
  const candidates = enemies.filter(target => canAutoTarget(target) && inHeroSkillField(target, arena));
  if (!candidates.length) {
    const cart = board.carts[enemy];
    return !enemies.length && cart && live(cart) ? [cart] : [];
  }
  const chain: Target[] = [];
  let from = unit;
  while (candidates.length && chain.length < THUNDER_CHANNEL.maxTargets) {
    let best = -1;
    for (let i = 0; i < candidates.length; i++) {
      const a = candidates[i];
      // The general's attack radius applies to the first link, not the lateral hops it enables.
      if (chain.length ? !inHop(from, a) : !inHeroAttackRange(board, unit, a)) continue;
      if (best === -1) { best = i; continue; }
      const b = candidates[best];
      const rank = Number(!!a.hero) - Number(!!b.hero);
      if (rank > 0) continue;
      const preference = chain.length ? 0 : Number(b.id === previous) - Number(a.id === previous);
      const distance = distance2(from, a) - distance2(from, b);
      if (rank < 0 || preference < 0 || (preference === 0 && (distance < 0 || (distance === 0 && a.id < b.id)))) best = i;
    }
    if (best === -1) break;
    const [selected] = candidates.splice(best, 1);
    chain.push(selected);
    from = selected;
  }
  return chain;
}

export function advanceThunderChannels(board: CombatBoard, damage: Damage[], cues: HeroSkillCue[], time: number, arena: typeof ARENA) {
  // Reuse the damage queue's ordering, including lethal hits already scheduled this step.
  let predicted: Map<Target, number> | undefined;
  for (const unit of board.soldiers) {
    const cast = unit.thunderCast;
    if (!cast) continue;
    if (!unit.hp || time + EPSILON >= cast.until) {
      unit.thunderCast = undefined;
      if (unit.hp) unit.thunderRecoverUntil = cast.until + STRIKE_TIME * .55;
      continue;
    }
    const pulse = time + EPSILON >= cast.nextPulseAt;
    if (pulse && !predicted) {
      predicted = new Map();
      for (const hit of damage) predicted.set(hit.target, (predicted.get(hit.target) ?? hit.target.hp) - damageAfterDefense(hit, time));
    }
    const live = (target: Target) => (predicted?.get(target) ?? target.hp) > 0;
    let targets = cast.targets.map(id => board.entities.get(id)).filter((target): target is Target =>
      !!target && live(target) && canAutoTarget(target) && inHeroSkillField(target, arena));
    // Cut disconnected links visually as soon as someone moves too far, not half a second later.
    const openedGap = targets.some((target, index) => index > 0 && !inHop(targets[index - 1], target));
    const primaryOutOfRange = targets[0] && !inHeroAttackRange(board, unit, targets[0]);
    if (pulse || targets.length !== cast.targets.length || openedGap || primaryOutOfRange) {
      targets = planChain(board, unit, arena, targets[0]?.id, live);
      cast.targets = targets.map(target => target.id);
    }
    const fallback = unit.strikeDirection ?? { dirX: unit.aimX, dirY: unit.aimY };
    const first = targets[0];
    const facing = first ? heroDirection(unit, first, fallback) : fallback;
    unit.strikeDirection = facing;
    const pose = { hero: 'hero-zhang-fei' as const, x: unit.x, y: unit.y, ...facing,
      targetDistance: first ? Math.sqrt(distance2(unit, first)) : Infinity };
    const hitOrigin = heroCastSocket(pose);
    // The drawn arc stays attached to the raised spear tip even at point blank.
    // Keep the old origin for damage directions and leave chain targeting alone.
    const tip = heroVisualCastSocket({ ...pose, targetDistance: Infinity });
    const nodes = targets.map(endpoint);
    const head = nodes[0] ? heroDirection(tip, nodes[0], facing) : facing;
    const { dirX, dirY } = heroReleaseDirection(tip, head);
    const source = { x: tip.x, y: tip.y, dirX, dirY, depthY: unit.y + 1, at: time, style: 'thunder' as const };
    if (cast.startedAt === time) cues.push({ ...source, kind: 'muzzle' });
    cues.push({ ...source, kind: 'chain', startedAt: cast.startedAt, until: cast.until, nodes });
    if (!pulse) continue;
    cast.nextPulseAt += THUNDER_CHANNEL.interval;
    for (const [index, target] of targets.entries()) {
      const hit: Damage = { target, kind: 'wave', team: unit.team, style: 'thunder', amount: unit.stats.damage, sourceHeroId: unit.id,
        direction: heroDirection(index > 0 ? nodes[index - 1] : hitOrigin, nodes[index], facing) };
      damage.push(hit);
      predicted!.set(target, (predicted!.get(target) ?? target.hp) - damageAfterDefense(hit, time));
    }
  }
}
