import { DESIGN } from '../catalog.ts';
import { ARENA, COMBAT_STEP } from './config.ts';
import { hitY } from './damage.ts';
import { touchesHeroBurstArt } from './hero-burst-mask.ts';
import type { CombatBoard, Projectile, Soldier, Target } from './model.ts';
import { HERO_BEAM_TIME, HERO_DISSOLVE_TIME, HERO_EFFECT_TIME, HERO_ENHANCED_TRAIL_TIME, HERO_GRAZE_SCALE, HERO_MUZZLE_TIME, HERO_ORBIT_TOUCH, HERO_SKILLS,
  HERO_SPLIT_SCALE, HERO_SPLIT_SPEED, heroDirection, heroOrbit } from './hero-skill-rules.ts';
import { canAutoTarget } from './auto-target.ts';
import { enemyTier, distance2, inHeroSkillField } from './targeting.ts';
import type { Damage, Direction, HeroSkillCue, Pos } from './model.ts';
import type { HeroAttackStyle } from './attack-style.ts';
import { JADE_DOUBLE_SLASH } from './normal-skills/guan-yu.ts';

// Leave room for the longest blade artwork to clear the field before recycling a miss.
const EXIT_MARGIN = 160;

function contactDistance(shot: Projectile, target: Target, step: number) {
  const dx = target.x - shot.x, dy = hitY(target) - shot.y;
  const radius = target.radius;
  if (Math.abs(dx) > radius + step || Math.abs(dy) > radius + step) return Infinity;
  const across = dx * shot.dirY - dy * shot.dirX;
  if (Math.abs(across) > radius) return Infinity;
  const along = dx * shot.dirX + dy * shot.dirY;
  const halfChord = Math.sqrt(radius * radius - across * across);
  // Test the complete segment, so a fast shot cannot skip over a small unit.
  return along + halfChord >= 0 && along - halfChord <= step ? Math.max(0, along - halfChord) : Infinity;
}

export function firstWaveContact(roster: CombatBoard, shot: Projectile, step: number, remainingHp?: ReadonlyMap<Target, number>) {
  const enemy = shot.team === 'ally' ? 'enemy' : 'ally';
  let first: Target | undefined;
  let distance = Infinity;
  for (const target of roster.teams[enemy]) {
    if ((remainingHp?.get(target) ?? target.hp) <= 0) continue;
    const contact = contactDistance(shot, target, step);
    if (contact < distance) { first = target; distance = contact; }
  }
  const cart = roster.carts[enemy];
  if (cart && (remainingHp?.get(cart) ?? cart.hp) > 0 && contactDistance(shot, cart, step) < distance) return cart;
  return first;
}

export function advanceMissedWave(shot: Projectile, step: number, margin = EXIT_MARGIN) {
  shot.x += shot.dirX * step;
  shot.y += shot.dirY * step;
  shot.traveled = (shot.traveled ?? 0) + step;
  return shot.x >= -margin && shot.x <= DESIGN.width + margin &&
    shot.y >= -margin && shot.y <= DESIGN.height + margin;
}
export function heroCueLife(cue: HeroSkillCue) {
  switch (cue.kind) {
    case 'muzzle': return HERO_MUZZLE_TIME;
    case 'dissolve': return cue.trail && cue.style !== 'wind' ? HERO_ENHANCED_TRAIL_TIME : HERO_DISSOLVE_TIME;
    case 'beam': return HERO_BEAM_TIME;
    case 'chain': return COMBAT_STEP;
    case 'burst': return HERO_EFFECT_TIME;
  }
}
const opposite = (shot: Projectile) => shot.team === 'ally' ? 'enemy' as const : 'ally' as const;
const live = (target: Target, hp?: ReadonlyMap<Target, number>) => (hp?.get(target) ?? target.hp) > 0;
const at = (p: Pos & Direction, d: number): Pos => ({ x: p.x + p.dirX * d, y: p.y + p.dirY * d });

/** Sweep an oriented ellipse along this update, not a point at the end of the frame. */
function sweep(shot: Pos & Direction, target: Target, step: number, along: number, across: number) {
  const dx = target.x - shot.x, dy = hitY(target) - shot.y;
  const ae = along + target.radius, ce = across + target.radius;
  if (Math.abs(dx) > step + ae + ce || Math.abs(dy) > step + ae + ce) return Infinity;
  const side = (dx * shot.dirY - dy * shot.dirX) / ce;
  if (Math.abs(side) > 1) return Infinity;
  const center = dx * shot.dirX + dy * shot.dirY;
  const span = ae * Math.sqrt(Math.max(0, 1 - side * side));
  return center + span >= 0 && center - span <= step ? Math.max(0, center - span) : Infinity;
}

function contactPoint(waveCenter: Pos, target: Target): Pos {
  const dx = target.x - waveCenter.x, dy = hitY(target) - waveCenter.y;
  const distance = Math.hypot(dx, dy);
  if (distance <= target.radius) return waveCenter;
  const fraction = 1 - target.radius / distance;
  return { x: waveCenter.x + dx * fraction, y: waveCenter.y + dy * fraction };
}

function splitTargets(candidates: readonly Target[], center: Pos, reach: number, omit: ReadonlySet<string>) {
  return candidates.filter((unit): unit is Soldier => unit.kind === 'soldier' && canAutoTarget(unit) && !omit.has(unit.id) &&
    distance2(center, { x: unit.x, y: hitY(unit) }) <= reach ** 2)
    .sort((a, b) => Number(!!a.hero) - Number(!!b.hero) || distance2(center, a) - distance2(center, b) || a.id.localeCompare(b.id))
    .slice(0, 3);
}

/** Match three release positions to distinct targets without crossing all three trails over each other. */
function matchTargets(origins: readonly Pos[], targets: readonly Target[]) {
  let best: Target[] = [], score = Infinity;
  function search(path: Target[], cost: number) {
    if (path.length === targets.length) {
      if (cost < score) { best = path; score = cost; }
      return;
    }
    for (const target of targets) if (!path.includes(target))
      search([...path, target], cost + distance2(origins[path.length], { x: target.x, y: hitY(target) }));
  }
  search([], 0);
  return best;
}

function releaseChildren(shot: Projectile, center: Pos, travel: number, time: number,
  spawn: Projectile[], candidates: readonly Target[], hits: Set<string>) {
  const style = shot.heroWave!.style;
  const { split, splitReach } = HERO_SKILLS[style];
  if (!split || !splitReach) return;
  const targets = splitTargets(candidates, center, splitReach, hits);
  const origins = Array.from({ length: targets.length }, (_, i) => style === 'wind' ? heroOrbit(center, travel, i) : center);
  matchTargets(origins, targets).forEach((target, i) => {
    const origin = origins[i], end = { x: target.x, y: hitY(target) };
    const direction = heroDirection(origin, end, shot);
    spawn.push({ ...origin, ...direction, kind: 'wave', team: shot.team, targetId: target.id, style,
      ...(shot.sourceHeroId && { sourceHeroId: shot.sourceHeroId }),
      damage: Math.max(1, Math.floor(shot.damage * split)), speed: HERO_SPLIT_SPEED, traveled: 0, launchedAt: time,
      heroWave: { origin, style, variant: 'split', limit: Math.hypot(end.x - origin.x, end.y - origin.y) + 32,
        hits, canHitCart: false, ...(style === 'halberd' && { spin: { age: travel / shot.speed, bearing: Math.atan2(shot.dirY, shot.dirX) } }) } });
  });
}

/** Consume one main or child flight. Damage, split, light beam and visible blast centers originate here. */
export function resolveHeroWave(board: CombatBoard, shot: Projectile, step: number, time: number,
  damage: Damage[], cues: HeroSkillCue[], spawned: Projectile[], hp?: ReadonlyMap<Target, number>, arena = ARENA) {
  const wave = shot.heroWave!;
  const { style } = wave;
  const profile = HERO_SKILLS[style];
  const traveled = shot.traveled ?? 0;
  const advance = Math.max(0, Math.min(step, wave.limit - traveled));
  const split = wave.variant === 'split';
  const beam = profile.beam && !split;
  const size = split ? HERO_SPLIT_SCALE : wave.jadeStage === 'small' ? JADE_DOUBLE_SLASH.smallScale : 1;
  const direction = { dirX: shot.dirX, dirY: shot.dirY };
  const axial = (point: Pos) => (point.x - wave.origin.x) * shot.dirX + (point.y - wave.origin.y) * shot.dirY;
  const crossesRelease = (target: Target) => axial({ x: target.x, y: hitY(target) }) + target.radius >= 0;
  const candidates: Target[] = board.teams[opposite(shot)].filter(target =>
    live(target, hp) && inHeroSkillField(target, arena) && crossesRelease(target));
  const cart = board.carts[opposite(shot)];
  if (cart && wave.canHitCart && live(cart, hp) && crossesRelease(cart) &&
    (enemyTier(board, shot.team) ?? 'cart') === 'cart') candidates.push(cart);
  const collision = candidates.flatMap(target => {
    if (wave.hits.has(target.id)) return [];
    const d = sweep(shot, target, advance, profile.along * size, profile.across * size);
    return Number.isFinite(d) ? [{ target, d }] : [];
  }).sort((a, b) => a.d - b.d || a.target.id.localeCompare(b.target.id));
  const primary = collision[0];
  const terminal = split || profile.burst > 0;
  const hit = (target: Target, amount: number, mark?: Damage['skillMark']) => damage.push({
    target, kind: 'wave', team: shot.team, amount, style, direction,
    ...(shot.sourceHeroId && { sourceHeroId: shot.sourceHeroId }), ...(mark && { skillMark: mark }),
  });

  if (wave.grazed) {
    // The visible satellites have independent swept contacts before they detach. Sample the curved arc in
    // subsegments as well, so hard ray turns and fast shots cannot leave holes in the trail's moving heads.
    const end = terminal && primary ? primary.d : advance;
    const substeps = Math.max(1, Math.ceil(end / 9));
    for (let i = 0; i < 3; i++) for (let j = 0; j < substeps; j++) {
      const d0 = end * j / substeps, d1 = end * (j + 1) / substeps;
      const a = heroOrbit(at(shot, d0), traveled + d0, i), b = heroOrbit(at(shot, d1), traveled + d1, i);
      const vector = heroDirection(a, b, direction), distance = Math.hypot(b.x - a.x, b.y - a.y);
      for (const enemy of candidates) {
        if (enemy.kind === 'cart' || enemy === primary?.target || enemy.id === shot.targetId || wave.grazed.has(enemy.id)) continue;
        if (!Number.isFinite(sweep({ ...a, ...vector }, enemy, distance, HERO_ORBIT_TOUCH, HERO_ORBIT_TOUCH))) continue;
        wave.grazed.add(enemy.id);
        hit(enemy, Math.max(1, Math.floor(shot.damage * HERO_GRAZE_SCALE)), 'graze');
      }
    }
  }
  if (beam) {
    cues.push({ ...at(shot, 0), ...direction, at: time, kind: 'beam', style, length: advance });
    // The arc is already a full line, never a traveling projectile. Its endpoint just loses energy.
    cues.push({ ...at(shot, advance), ...direction, at: time + HERO_BEAM_TIME * .68, kind: 'dissolve', style, core: true });
  }
  if (terminal && primary) {
    wave.hits.add(primary.target.id);
    // The confirmed impact already owns the flash. Keep only the old tail alive here.
    if (traveled + primary.d >= (style === 'halberd' && split ? 24 : 31)) cues.push({ ...at(shot, primary.d), ...direction, at: time,
      kind: 'dissolve', style, core: false, trail: { speed: shot.speed, traveled: traveled + primary.d, split, ...(wave.spin && { spin: wave.spin }) } });
    if (split) {
      hit(primary.target, shot.damage, 'split');
    } else {
      const waveCenter = at(shot, primary.d);
      // A broad wave first touches with its leading edge. Land the strengthened blast at that
      // contact, not behind it at the center of the wave. Its trailing samples still end at waveCenter.
      const center = profile.burstAlong ? contactPoint(waveCenter, primary.target) : waveCenter;
      const radiusX = profile.burstAlong ?? profile.burst;
      cues.push({ ...center, ...direction, at: time, kind: 'burst', style, radius: profile.burst });
      hit(primary.target, shot.damage, 'area');
      for (const candidate of candidates) {
        if (wave.hits.has(candidate.id) || wave.grazed?.has(candidate.id)) continue;
        // Landed tide/fire is ground-aligned, like its art. The other bursts use equal axes.
        const reachX = radiusX + candidate.radius;
        const reachY = profile.burst + candidate.radius;
        const dx = candidate.x - center.x, dy = hitY(candidate) - center.y;
        if ((dx / reachX) ** 2 + (dy / reachY) ** 2 > 1) continue;
        if (touchesHeroBurstArt(style, dx, dy, candidate.radius, profile.burst, radiusX) === false) continue;
        wave.hits.add(candidate.id);
        hit(candidate, Math.max(1, Math.floor(shot.damage * .44)), 'area');
      }
      // Already-touched bodies cannot absorb a branch, even when the first hit was nonlethal.
      if (profile.split) releaseChildren(shot, center, traveled + primary.d, time, spawned, candidates,
        new Set([...wave.hits, ...(wave.grazed ?? [])]));
    }
    return false;
  }
  for (const { target, d } of collision) {
    wave.hits.add(target.id);
    if (shot.damage > 0) hit(target, target.id === shot.targetId ? shot.damage : Math.max(1, Math.floor(shot.damage * .50)),
      wave.jadeStage === 'big' ? 'jade-big' : wave.jadeStage === 'small' ? 'jade-small' : undefined);
    if (profile.maxTargets !== undefined && wave.hits.size >= profile.maxTargets) {
      // The final impact replaces the core; the already-emitted trail remains cosmetic.
      if (traveled + d >= 31) cues.push({ ...at(shot, d), ...direction, at: time, kind: 'dissolve', style, core: false,
        trail: { speed: shot.speed, traveled: traveled + d, split: false, ...(wave.jadeStage && { jadeStage: wave.jadeStage }) } });
      return false;
    }
  }
  if (beam) return false;
  if (advanceMissedWave(shot, advance, style === 'iron' ? 1800 : EXIT_MARGIN) && traveled + advance < wave.limit - 1e-8) return true;
  // An exhausted or off-field wave no longer exists for combat. Only its pixels can linger.
  cues.push({ x: shot.x, y: shot.y, ...direction, at: time, kind: 'dissolve', style, core: true,
    trail: { speed: shot.speed, traveled: traveled + advance, split, ...(wave.spin && { spin: wave.spin }),
      ...(wave.jadeStage && { jadeStage: wave.jadeStage }) } });
  return false;
}
