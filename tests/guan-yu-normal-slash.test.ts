import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { COMBAT_STEP } from '../src/battle/combat/config.ts';
import { HERO_SKILLS } from '../src/battle/combat/hero-skill-rules.ts';
import { JADE_DOUBLE_SLASH } from '../src/battle/combat/normal-skills/guan-yu.ts';
import { resolveHeroWave } from '../src/battle/combat/hero-projectile.ts';
import { hitY } from '../src/battle/combat/damage.ts';
import type { Damage, HeroSkillCue, Projectile, Soldier } from '../src/battle/combat/model.ts';
import { CombatSimulation } from '../src/battle/combat/simulation.ts';
import { ChallengeCombat } from '../src/challenge/combat.ts';
import { RUNTIME_RESOURCES } from '../src/resources.ts';
import { drawSkillBurst } from '../src/battle/skill-impact-fx.ts';
import type { SkillImpact } from '../src/battle/skill-impact-fx.ts';
import { BATTLE_FORMATION } from './fixtures/battle.ts';

const hero = { id: 'guan', hero: 'hero-guan-yu', team: 'ally', troop: 'lancer', x: 360, y: 960 } as const;
const enemy = { id: 'durable', x: 360, y: 820, troop: 'guard', team: 'enemy', maxHp: 100000 } as const;
const carts = { ally: { ...BATTLE_FORMATION.carts.ally, cannon: undefined },
  enemy: { ...BATTLE_FORMATION.carts.enemy, cannon: undefined } };
class Trial extends ChallengeCombat {
  protected override beforeAttacks() {}
  target() {
    this.commanders!.ally.nextWaveAt = this.carts.ally.cannon!.readyAt = Infinity;
    return this.roster.spawnRecruit(enemy, 0, undefined, { maxHp: enemy.maxHp, moveSpeed: 0 });
  }
}

function duel(mode: 'versus' | 'challenge') {
  const battle = mode === 'challenge' ? new Trial([hero], () => .99) : new CombatSimulation({ carts, soldiers: [hero, enemy] }, () => .99);
  const target = battle instanceof Trial ? battle.target() : battle.soldiers.find(unit => unit.id === enemy.id)!;
  target.stats = { ...target.stats, moveSpeed: 0 };
  target.readyAt = Infinity;
  return { battle, target };
}

for (const mode of ['versus', 'challenge'] as const) test(`${mode}: Guan Yu emits big then small, two real hits share one damage budget`, () => {
  const { battle, target } = duel(mode);
  const releases: Array<{ at: number; small: boolean }> = [];
  const impacts = new Map<number, number>();
  const smallImpacts = new Set<number>();
  const energyByImpact: number[] = [];
  let shooter: Soldier | undefined;
  let expected = 0, consecutive = 0;
  for (let i = 0; i < 240 && impacts.size < 2; i++) {
    battle.step();
    for (const cue of battle.heroSkillCues) {
      if (cue.kind !== 'muzzle' || cue.style !== 'jade' || cue.at !== battle.elapsed) continue;
      releases.push({ at: cue.at, small: cue.jadeStage === 'small' });
      if (cue.jadeStage === 'small') continue;
      shooter = battle.soldiers.find(unit => unit.hero === hero.hero)!;
      expected = shooter.stats.damage;
      shooter.readyAt = Infinity;
    }
    for (const hit of battle.impacts) {
      if (hit.kind !== 'wave' || hit.style !== 'jade' || hit.targetId !== target.id) continue;
      if (!impacts.has(hit.at)) energyByImpact.push(shooter?.heroUltimate?.cooldownReadyAt ?? 0);
      impacts.set(hit.at, hit.damage);
      if (hit.skillMark === 'jade-small') smallImpacts.add(hit.at);
    }
    if (impacts.size === 1) consecutive++;
  }
  assert.deepEqual(releases.map(it => it.small), [false, true]);
  const gap = releases[1].at - releases[0].at;
  assert.ok(Math.abs(gap - 4 * COMBAT_STEP) < 1e-8, 'the small blade follows within one swing');
  const [big, small] = [...impacts.values()];
  assert.ok(consecutive > 0 && big > small && small > 0);
  assert.equal(small, Math.floor(expected * JADE_DOUBLE_SLASH.smallDamageRatio));
  assert.equal(big + small, expected);
  assert.equal(target.maxHp - target.hp, expected);
  assert.equal(energyByImpact.length, 2); assert.equal(energyByImpact[0], energyByImpact[1], 'neither hit shortens CD');
  assert.deepEqual([...smallImpacts], [[...impacts.keys()][1]], 'select the small contact art only for its own actual hit');
});

test('the second slash has a narrower sweep, and a miss only emits fade', () => {
  const battle = new CombatSimulation({ carts, soldiers: [enemy] }, () => .99);
  const target = battle.soldiers.find(unit => unit.id === enemy.id)!;
  const side = target.radius + HERO_SKILLS.jade.across * (1 + JADE_DOUBLE_SLASH.smallScale) / 2;
  const x = target.x - 50, y = hitY(target) + side;
  function fire(small: boolean) {
    const shot: Projectile = { kind: 'wave', team: 'ally', targetId: target.id, x, y, dirX: 1, dirY: 0,
      speed: 1000, damage: 50, style: 'jade', heroWave: { style: 'jade', limit: 110,
        origin: {x, y}, variant: 'main', canHitCart: false, hits: new Set(), jadeStage: small ? 'small' : 'big' } };
    const hits: Damage[] = [], cues: HeroSkillCue[] = [];
    const board = { soldiers: [target], carts: battle.carts, teams: { ally: [], enemy: [target] },
      entities: new Map([[target.id, target]]) };
    resolveHeroWave(board, shot, 110, 1, hits, cues, []);
    return { hits, cues };
  }
  assert.equal(fire(false).hits[0]?.target, target);
  const miss = fire(true);
  assert.deepEqual(miss.hits, []);
  assert.ok(miss.cues.some(cue => cue.kind === 'dissolve' && cue.core && cue.trail?.jadeStage === 'small'));
  assert.ok(miss.cues.every(cue => cue.kind !== 'burst' && cue.kind !== 'muzzle'));
});

for (const mode of ['versus', 'challenge'] as const) for (const outcome of ['canceled', 'missed'] as const) {
  test(`${mode}: a ${outcome} follow-up cannot deal damage, flash on impact, or charge`, () => {
    const { battle, target } = duel(mode);
    const newBig = () => battle.projectiles.find(shot => shot.launchedAt === battle.elapsed && shot.heroWave?.jadeStage === 'big');
    for (let i = 0; i < 180 && !newBig(); i++) battle.step();
    const big = newBig();
    assert.ok(big, 'the first blade was truly emitted');
    const shooter = battle.soldiers.find(unit => unit.id === big.sourceHeroId)!;
    shooter.readyAt = Infinity;
    assert.equal(target.maxHp - target.hp, 0);
    const cooldownDeadline = shooter.heroUltimate?.cooldownReadyAt;
    assert.ok(cooldownDeadline !== undefined);
    if (outcome === 'canceled') {
      // Keep the caster alive; the incoming recoil cancels the armed release, not the flying blade.
      shooter.knockback = { at: battle.elapsed, duration: .2, distance: 0, dirX: 1, dirY: 0 };
    }
    const smallShots = new Set<Projectile>();
    const smallMuzzles: number[] = [];
    const smallEnds: number[] = [];
    const marks: Array<{ stage: string | undefined; damage: number }> = [];
    let dodged = false;
    for (let i = 0; i < 36; i++) {
      battle.step();
      for (const shot of battle.projectiles) if (shot.heroWave?.jadeStage === 'small') smallShots.add(shot);
      for (const cue of battle.heroSkillCues) if (cue.at === battle.elapsed) {
        if (cue.kind === 'muzzle' && cue.jadeStage === 'small') smallMuzzles.push(cue.at);
        if (cue.kind === 'dissolve' && cue.core && cue.trail?.jadeStage === 'small') smallEnds.push(cue.at);
      }
      for (const hit of battle.impacts) if (hit.at === battle.elapsed && hit.team === 'ally' && hit.style === 'jade') {
        assert.equal(hit.targetId, target.id);
        marks.push({ stage: hit.skillMark, damage: hit.damage });
      }
      if (outcome === 'missed' && !dodged && marks.some(mark => mark.stage === 'jade-big') && smallShots.size > 0) {
        target.x += 220;
        dodged = true;
      }
    }
    const firstDamage = shooter.stats.damage - Math.floor(shooter.stats.damage * JADE_DOUBLE_SLASH.smallDamageRatio);
    assert.deepEqual(marks, [{ stage: 'jade-big', damage: firstDamage }]);
    assert.equal(target.maxHp - target.hp, firstDamage);
    assert.equal(shooter.heroUltimate?.cooldownReadyAt, cooldownDeadline, 'the real first hit does not shorten CD');
    assert.equal(smallShots.size, outcome === 'missed' ? 1 : 0);
    assert.equal(smallMuzzles.length, smallShots.size);
    assert.equal(smallEnds.length, smallShots.size);
    if (outcome === 'missed') {
      assert.ok(dodged && !battle.projectiles.some(shot => smallShots.has(shot)));
      assert.ok(Math.abs(smallMuzzles[0] - big.launchedAt! - 4 * COMBAT_STEP) < 1e-8);
      assert.ok(smallEnds[0] > smallMuzzles[0], 'the second blade flew and faded without a contact');
    }
  });
}

test('a removed caster does not fire the queued second slash; the first blade keeps flying', () => {
  const battle = new CombatSimulation({ carts, soldiers: [hero, enemy] }, () => .99);
  const [shooter, target] = battle.soldiers;
  target.stats = { ...target.stats, moveSpeed: 0 };
  target.readyAt = Infinity;
  for (let i = 0; i < 140 && !battle.heroSkillCues.some(cue => cue.kind === 'muzzle' && cue.style === 'jade'); i++) battle.step();
  assert.ok(battle.heroSkillCues.some(cue => cue.kind === 'muzzle' && cue.style === 'jade'));
  shooter.hp = 0;
  for (let i = 0; i < 22; i++) {
    battle.step();
    assert.ok(!battle.projectiles.some(shot => shot.heroWave?.jadeStage === 'small'));
    assert.ok(!battle.heroSkillCues.some(cue => cue.kind === 'muzzle' && cue.jadeStage === 'small'));
  }
  const firstDamage = shooter.stats.damage - Math.floor(shooter.stats.damage * JADE_DOUBLE_SLASH.smallDamageRatio);
  assert.equal(target.maxHp - target.hp, firstDamage);
  assert.equal(shooter.heroUltimate?.hits ?? 0, 0, 'the flying first blade cannot charge its dead caster');
});

test('only confirmed Jade hits select their own close-contact strip, which clears quickly', () => {
  const source = {} as CanvasImageSource;
  const calls: { y: number; x: number }[] = [];
  const ctx = { save() {}, restore() {}, rotate() {}, translate() {},
    drawImage(_sheet: CanvasImageSource, x: number, y: number) { calls.push({ x, y }); } } as unknown as CanvasRenderingContext2D;
  const hit: SkillImpact = { x: 300, y: 820, at: 1, kind: 'wave', style: 'jade', target: 'soldier',
    targetId: 'target', team: 'ally', damage: 10, skillMark: 'jade-big', direction: { dirX: 1, dirY: 0 } };
  const art = { guanYuNormal: source };
  drawSkillBurst(ctx, hit, .98, true, art);
  drawSkillBurst(ctx, hit, 1, true, art);
  drawSkillBurst(ctx, { ...hit, skillMark: 'jade-small' }, 1, true, art);
  drawSkillBurst(ctx, { ...hit, skillMark: 'area' }, 1, true, art);
  drawSkillBurst(ctx, hit, 1.20, true, art);
  assert.deepEqual(calls, [{ x: 0, y: 4 * 192 }, { x: 0, y: 4 * 192 }, { x: 0, y: 5 * 192 }, { x: 0, y: 5 * 192 }]);
});

test('generated Guan Yu normal atlas is a separate packaged WebP, not the existing ultimate', async () => {
  const path = 'assets/battle/vfx/guan-yu-normal-slashes.webp';
  assert.ok(RUNTIME_RESOURCES.some(it => it.path === path && it.group === 'hero-skills'));
  const atlas = await readFile(new URL(`../${path}`, import.meta.url));
  assert.equal(atlas.toString('ascii', 8, 12), 'WEBP');
});

