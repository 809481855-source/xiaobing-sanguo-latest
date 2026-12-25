import { advanceBrawlerFists, releaseBrawlerFist } from './brawler-fist.ts';
import { airborneLift, canEngage, cavalryCanHitAir } from './airborne.ts';
import type { Team } from '../catalog.ts';
import { attackStyle, isHeroAttackStyle, SWING_FX_TIME } from './attack-style.ts';
import type { AttackStyle } from './attack-style.ts';
import { ARENA, COMBAT_STEP, HERO_ARRIVAL_POSE_TIME, LORD_SKILLS, STRIKE_TIME } from './config.ts';
import type { Muzzle } from './config.ts';
import { damageAfterDefense, hitY } from './damage.ts';
import { advanceMissedWave, firstWaveContact, resolveHeroWave } from './hero-projectile.ts';
import { heroCastSocket, heroReleaseDirection, heroVisualCastSocket } from './hero-skill-origin.ts';
import { inHeroAttackRange } from './hero-attack-range.ts';
import { advanceThunderChannels, startThunderChannel } from './thunder-channel.ts';
import { HERO_SKILLS } from './hero-skill-rules.ts';
import { JADE_DOUBLE_SLASH, armGuanYuFollowUp, guanYuLaunchOrigin, releaseGuanYuFollowUps } from './normal-skills/guan-yu.ts';
import { HERO_SKILL_RELEASE_GAP, heroSkillCooldown } from './hero-skill-timing.ts';
import type { Cart, CombatBoard, Damage, HeroSkillCue, HeroSkillInterceptor, Projectile, ProjectileKind, ShellMiss, Swing, Target } from './model.ts';
import type { AttackOrder } from './movement.ts';
import { planShellFlight, sampleShellArc } from './shell-arc.ts';
import type { ShellFlight } from './shell-arc.ts';
import { attackReach, canAimCannon, cartTarget, distance2, enemyTier, matchesPriority } from './targeting.ts';

function launch(projectiles: Projectile[], time: number, kind: ProjectileKind, from: Muzzle, team: Team, target: Target, speed: number, damage: number, style?: AttackStyle, flight?: ShellFlight, launchLift = 0) {
  const dx = target.x - from.x, dy = hitY(target) - from.y;
  const distance = Math.hypot(dx, dy);
  const projectile: Projectile = {
    kind, ...from, team, targetId: target.id, speed, damage, style, traveled: 0,
    dirX: distance > 0 ? dx / distance : 0,
    dirY: distance > 0 ? dy / distance : team === 'ally' ? -1 : 1,
  };
  if (flight) {
    projectile.flight = flight;
    Object.assign(projectile, sampleShellArc(flight.arc, 0));
  }
  // Keep projectile hit travel on its original plane; only the rendered trajectory is projected.
  if (kind !== 'wave') {
    const targetLift = target.kind === 'soldier' ? airborneLift(target, time) : 0;
    if (launchLift || targetLift) projectile.airView = { from: launchLift, to: targetLift, distance };
  }
  projectile.launchedAt = time;
  projectiles.push(projectile);
  return projectile;
}

function fireCartShot(cart: Cart, target: Target, projectiles: Projectile[], time: number, damage: number, lofted: boolean) {
  const cannon = cart.cannon!;
  const muzzle = cannon.stats.muzzles[cannon.muzzleIndex];
  const flight = lofted ? planShellFlight(muzzle, target, cannon.stats.speed, cart.x) : undefined;
  const { dirX, dirY } = launch(projectiles, time, 'shell', muzzle, cart.team, target, cannon.stats.speed, damage, undefined, flight);
  cannon.flash = { ...muzzle, dirX, dirY, at: time };
  cannon.shotTarget = { x: target.x, y: target.y };
  cannon.muzzleIndex = (cannon.muzzleIndex + 1) % cannon.stats.muzzles.length;
  cannon.aim = undefined;
  cannon.readyAt = time + cannon.stats.cooldown;
}

/** A cleared frontline calls in a real long-range shell, not an immediate HP deduction. */
export function fireSiegeShot(cart: Cart, target: Cart, projectiles: Projectile[], time: number, damage: number) {
  if (!cart.hp || !target.hp || !cart.cannon || time + 1e-8 < cart.cannon.readyAt) return false;
  fireCartShot(cart, target, projectiles, time, damage, true);
  return true;
}

function aimAndFire(roster: CombatBoard, projectiles: Projectile[], cart: Cart, time: number, arena: typeof ARENA) {
  const cannon = cart.cannon;
  if (!cart.hp || !cannon) return;
  const priority = enemyTier(roster, cart.team);
  const lord = roster.commanders?.[cart.team]?.lord;
  const range = lord ? arena : undefined;
  const volley = LORD_SKILLS.cannon;
  const second = lord?.secondShell;
  if (lord && second) {
    if (time + 1e-8 < second.at) return;
    if (time > second.expiresAt + 1e-8) lord.secondShell = undefined;
    else {
      // Reacquire on the follow-up, but never ignore newly arrived higher-priority enemies.
      const target = cartTarget(roster, cart, priority, range);
      if (!target) return;
      const readyAt = cannon.readyAt;
      fireCartShot(cart, target, projectiles, time, cannon.stats.damage, cannon.stats.lofted ?? (cart.team === 'ally'));
      cannon.readyAt = readyAt;
      lord.secondShell = undefined;
      return;
    }
  }
  if (cannon.aim) {
    const target = roster.entities.get(cannon.aim.targetId);
    if (!target || !matchesPriority(target, priority) || !canAimCannon(cart, target, range)) cannon.aim = undefined;
    else {
      if (time + 1e-8 < cannon.aim.fireAt) return;
      fireCartShot(cart, target, projectiles, time, cannon.stats.damage, cannon.stats.lofted ?? (cart.team === 'ally'));
      if (lord) {
        const at = time + volley.shotGap;
        lord.secondShell = { at, expiresAt: at + volley.followThrough };
        lord.lastVolleyAt = time;
        cannon.readyAt = time + volley.cooldown;
      }
      return;
    }
  }
  if (time + (lord ? cannon.stats.windup : 0) + 1e-8 < cannon.readyAt) return;
  const target = cartTarget(roster, cart, priority, range);
  if (target) cannon.aim = { targetId: target.id, fireAt: Math.max(cannon.readyAt, time + cannon.stats.windup) };
}

function fly(roster: CombatBoard, projectiles: Projectile[], damage: Damage[], misses: ShellMiss[], time: number, cues: HeroSkillCue[], arena: typeof ARENA) {
  const spawned: Projectile[] = [];
  let active = 0, forecasted = 0;
  let remainingHp: Map<Target, number> | undefined;
  for (const projectile of projectiles) {
    const { flight, shellTint } = projectile;
    const visual = shellTint ? { shellTint } : undefined;
    if (flight) {
      const { arc } = flight;
      const sample = sampleShellArc(arc, ++flight.tick / arc.ticks);
      projectile.traveled = (projectile.traveled ?? 0) + Math.hypot(sample.x - projectile.x, sample.y - projectile.y);
      Object.assign(projectile, sample);
      if (flight.tick < arc.ticks) {
        projectiles[active++] = projectile;
        continue;
      }
      const { landing } = arc;
      const { dirX, dirY } = sample;
      const direction = { dirX, dirY };
      // Only the original target can be hit, and only at the frozen landing point.
      const target = roster.entities.get(projectile.targetId);
      if (target?.hp && (target.x - landing.x) ** 2 + (target.y - landing.groundY) ** 2 <= (target.radius + 8) ** 2) {
        damage.push({ target, kind: 'shell', team: projectile.team, amount: projectile.damage, direction, landing, ...visual });
      } else misses.push({ ...landing, kind: 'shell', team: projectile.team, direction, at: time, ...visual });
      continue;
    }
    const step = projectile.speed * COMBAT_STEP;
    if (projectile.kind === 'wave') {
      // A kill earlier in this step must not absorb a later wave. Forecast only
      // the earlier queued projectile hits; actual HP still resolves in applyDamage.
      for (; forecasted < damage.length; forecasted++) {
        const hit = damage[forecasted];
        remainingHp ??= new Map();
        const hp = remainingHp.get(hit.target) ?? hit.target.hp;
        remainingHp.set(hit.target, Math.max(0, hp - damageAfterDefense(hit, time)));
      }
      if (projectile.heroWave) {
        if (resolveHeroWave(roster, projectile, step, time, damage, cues, spawned, remainingHp, arena)) projectiles[active++] = projectile;
        continue;
      }
      const target = firstWaveContact(roster, projectile, step, remainingHp);
      if (target) {
        const { dirX, dirY, team, style } = projectile;
        damage.push({ target, kind: 'wave', team, amount: projectile.damage, style, direction: { dirX, dirY } });
      } else if (advanceMissedWave(projectile, step)) projectiles[active++] = projectile;
      continue;
    }
    const target = roster.entities.get(projectile.targetId);
    if (!target?.hp) continue;
    const dx = target.x - projectile.x, dy = hitY(target) - projectile.y;
    const dist = Math.hypot(dx, dy);
    if (dist <= step) {
      const direction = projectile.kind === 'shell' ? {
        dirX: dist ? dx / dist : projectile.dirX, dirY: dist ? dy / dist : projectile.dirY,
      } : undefined;
      damage.push({ target, kind: projectile.kind, team: projectile.team, amount: projectile.damage, style: projectile.style, direction, ...visual });
    } else {
      projectile.dirX = dx / dist; projectile.dirY = dy / dist;
      projectile.x += projectile.dirX * step; projectile.y += projectile.dirY * step;
      projectile.traveled = (projectile.traveled ?? 0) + step;
      projectiles[active++] = projectile;
    }
  }
  projectiles.length = active;
  projectiles.push(...spawned);
}

/** Advances existing projectiles, releases strikes and fires cannons without applying damage. */
export function collectAttacks(roster: CombatBoard, orders: readonly AttackOrder[], projectiles: Projectile[], swings: Swing[], misses: ShellMiss[], time: number, arena = ARENA, cues: HeroSkillCue[] = [], intercept?: HeroSkillInterceptor) {
  const damage: Damage[] = [];
  if (roster.brawlerFists?.length) advanceBrawlerFists(roster.brawlerFists, roster, time, damage, intercept);
  while (swings.length && time - swings[0].at >= SWING_FX_TIME) swings.shift();
  fly(roster, projectiles, damage, misses, time, cues, arena);
  releaseGuanYuFollowUps(roster, roster.jadeFollowUps, projectiles, cues, time, intercept);
  // Oldest completed hero windup gets the next release slot. Only hero positions
  // are reordered; troop attacks retain their existing order and cadence.
  const waitingHeroes = orders.filter(({ unit }) => unit.hero).slice().sort((a, b) =>
    (a.unit.swingAt ?? Infinity) - (b.unit.swingAt ?? Infinity));
  let heroIndex = 0;
  for (const order of orders) {
    const { unit, target } = order.unit.hero ? waitingHeroes[heroIndex++] : order;
    if (!canEngage(unit, target)) { unit.swingAt = undefined; unit.mode = 'idle'; continue; }
    if (unit.thunderCast && time + 1e-8 < unit.thunderCast.until) continue;
    // Finish the brief deployment pose before warming up the first shot.
    if (unit.hero && unit.enteredAt !== undefined && time - unit.enteredAt + 1e-8 < HERO_ARRIVAL_POSE_TIME) continue;
    // Movement and knockback can push a target outside the range after it was selected this step.
    if (!inHeroAttackRange(roster, unit, target)) {
      unit.swingAt = undefined;
      unit.mode = 'idle';
      continue;
    }
    const range = attackReach(roster, unit, target);
    const style = attackStyle(unit.troop, unit.hero);
    if (unit.swingAt === undefined) {
      if (time + (unit.hero ? 1e-8 : 0) >= unit.readyAt && distance2(unit, target) <= (range + (unit.hero ? 0 : .01)) ** 2) {
        unit.swingAt = time + (isHeroAttackStyle(style) ? HERO_SKILLS[style].windup ?? unit.stats.windup : unit.stats.windup);
        unit.mode = 'windup';
      }
      continue;
    }
    if (time + 1e-8 < unit.swingAt) continue;
    const inRange = distance2(unit, target) <= (range + (unit.hero ? 0 : 13)) ** 2;
    const heroRelease = !!unit.hero && isHeroAttackStyle(style) && inRange;
    if (heroRelease && time + 1e-8 < (roster.heroLastReleaseAt ?? -Infinity) + HERO_SKILL_RELEASE_GAP) continue;
    if (heroRelease) roster.heroLastReleaseAt = time;
    unit.swingAt = undefined;
    unit.readyAt = time + (heroRelease && unit.hero ? heroSkillCooldown(unit.hero, unit.stats.cooldown) : unit.stats.cooldown);
    unit.mode = 'idle';
    unit.strikeUntil = time + STRIKE_TIME;
    const { weapon } = unit.stats;
    if (intercept && unit.hero && unit.hero !== 'hero-brawler' && inRange) {
      const dir = { dirX: unit.aimX, dirY: unit.aimY };
      const origin = heroVisualCastSocket({ hero: unit.hero, x: unit.x, y: unit.y, ...dir,
        targetDistance: Math.hypot(target.x - unit.x, target.y - unit.y) });
      if (intercept(unit.team, origin)) { unit.strikeDirection = dir; continue; }
    }
    if (unit.hero && isHeroAttackStyle(style)) {
      unit.strikeDirection = { dirX: unit.aimX, dirY: unit.aimY };
      if (style === 'thunder') {
        if (inRange) startThunderChannel(unit, target, time);
        continue;
      }
      if (inRange) {
        const profile = HERO_SKILLS[style];
        const cast = { hero: unit.hero, x: unit.x, y: unit.y, ...unit.strikeDirection,
          targetDistance: Math.hypot(target.x - unit.x, target.y - unit.y) };
        const socket = heroCastSocket(cast);
        const hitCenter = { x: target.x, y: hitY(target) };
        const origin = style === 'jade' && cast.hero === 'hero-guan-yu' ? guanYuLaunchOrigin(socket, hitCenter) : socket;
        const distance = Math.hypot(hitCenter.x - origin.x, hitCenter.y - origin.y);
        const shot = launch(projectiles, time, 'wave', { x: origin.x, y: origin.y }, unit.team, target,
          profile.speed, unit.stats.damage, style);
        shot.sourceHeroId = unit.id;
        shot.heroCast = { ...cast, projectileY: shot.y };
        const { dirX, dirY } = heroReleaseDirection(socket, shot);
        const muzzle = heroVisualCastSocket(cast, socket);
        shot.heroWave = { style, limit: style === 'iron' ? 100000 : Math.max(1, distance) + profile.carry, origin: { x: origin.x, y: origin.y },
          variant: 'main', hits: new Set(), canHitCart: target.kind === 'cart', ...(style === 'wind' && { grazed: new Set<string>() }) };
        const follow = style === 'jade' ? armGuanYuFollowUp(shot, time, distance, profile.carry) : undefined;
        if (follow) {
          unit.strikeUntil = time + Math.max(STRIKE_TIME, JADE_DOUBLE_SLASH.gap + .045);
          (roster.jadeFollowUps ??= []).push(follow);
        }
        cues.push({ x: muzzle.x, y: muzzle.y, dirX, dirY, style, at: time, kind: 'muzzle', depthY: cast.y + 1,
          ...(follow && { jadeStage: 'big' }) });
      }
      continue;
    }
    if (weapon.kind === 'melee') {
      const dx = target.x - unit.x, dy = target.y - unit.y;
      const length = Math.hypot(dx, dy);
      const direction = { dirX: length ? dx / length : unit.aimX, dirY: length ? dy / length : unit.aimY };
      unit.strikeDirection = direction;
      if (unit.hero !== 'hero-brawler') swings.push({ x: unit.x, y: unit.y - (unit.recruitedAt === undefined ? 43 : 23),
        ...direction,
        style, general: false, team: unit.team, at: time });
      if (inRange && unit.hero === 'hero-brawler') {
        const fists = roster.brawlerFists;
        if (fists) {
          const fist = releaseBrawlerFist(unit, target, time, direction);
          unit.brawlerPunchAt = time;
          unit.brawlerPunchTarget = fist.contact;
          fists.push(fist);
          if (fist.arrivesAt === time) advanceBrawlerFists(fists, roster, time, damage, intercept);
        }
      } else if (inRange) damage.push({ target, kind: 'melee', team: unit.team, amount: unit.stats.damage, style,
        ...(cavalryCanHitAir(unit) && { canHitAir: true }) });
    } else {
      unit.strikeDirection = { dirX: unit.aimX, dirY: unit.aimY };
      if (inRange) { const arrow = launch(projectiles, time, 'arrow', { x: unit.x + unit.aimX * 11, y: unit.y - (unit.recruitedAt === undefined ? 47 : 21) + unit.aimY * 11 },
        unit.team, target, weapon.speed, unit.stats.damage, style, undefined, airborneLift(unit, time));
        if (unit.hero) arrow.sourceHeroId = unit.id;
      }
    }
  }
  for (const team of ['ally', 'enemy'] as const) {
    const cart = roster.carts[team];
    if (cart) aimAndFire(roster, projectiles, cart, time, arena);
  }

  advanceThunderChannels(roster, damage, cues, time, arena);
  return damage;
}
