import assert from 'node:assert/strict';
import test from 'node:test';
import { drawImpactFx, drawProjectile, drawSwing } from '../src/battle/attack-fx.ts';
import { attackStyle, isHeroAttackStyle, PROJECTILE_FADE_TIME, SWING_FX_TIME } from '../src/battle/combat/attack-style.ts';
import { COMBAT_STEP, TROOP_STATS } from '../src/battle/combat/config.ts';
import type { HeroSprite } from '../src/battle/catalog.ts';
import { heroSkillCooldown } from '../src/battle/combat/hero-skill-timing.ts';
import { HERO_SKILLS } from '../src/battle/combat/hero-skill-rules.ts';
import { JADE_DOUBLE_SLASH } from '../src/battle/combat/normal-skills/guan-yu.ts';
import { HERO_TROOPS, STANDARD_HERO_POOL } from '../src/battle/combat/heroes.ts';
import { BATTLE_FORMATION } from './fixtures/battle.ts';
import { CombatSimulation } from '../src/battle/combat/simulation.ts';
import type { Projectile, SoldierSpawn } from '../src/battle/combat/simulation.ts';
import { BattleState } from '../src/battle/state.ts';
import { battleShake } from '../src/battle/camera-shake.ts';
import { drawDamageNumber } from '../src/battle/battle-ui.ts';
import { drawSkillGround, isSkillImpact, skillHitPose, SKILL_BURST_TIME } from '../src/battle/skill-impact-fx.ts';
import type { SkillImpact } from '../src/battle/skill-impact-fx.ts';
import { drawField } from '../src/battle/field.ts';
import { battleLayout } from '../src/battle/layout.ts';
import type { Art } from '../src/battle/art.ts';

const carts = {
  ally: { ...BATTLE_FORMATION.carts.ally, cannon: undefined },
  enemy: { ...BATTLE_FORMATION.carts.enemy, cannon: undefined },
};

function until(sim: CombatSimulation, condition: () => boolean) {
  for (let i = 0; i < 120 && !condition(); i++) sim.step();
  assert.ok(condition(), `effect not reached at ${sim.elapsed}s`);
}

const target: SoldierSpawn = { id: 'target', x: 360, y: 760, troop: 'guard', hero: 'hero-zhang-fei', team: 'enemy', maxHp: 1000 };

test('normal melee troops still emit directional swings and deal damage on release', () => {
  for (const troop of ['lancer', 'guard', 'cavalry'] as const) {
    const sim = new CombatSimulation({ carts, soldiers: [{ id: 'attacker', troop, team: 'ally', x: 360, y: 795 }, target] });
    const [unit, victim] = sim.soldiers;
    assert.equal(unit.stats, TROOP_STATS[troop]);
    sim.step();
    assert.equal(unit.mode, 'windup');
    assert.equal(sim.swings.length, 0);
    until(sim, () => sim.swings.some(swing => swing.team === 'ally'));
    const first = sim.swings.find(entry => entry.team === 'ally')!;
    assert.equal(first.style, troop);
    assert.equal(first.general, false);
    assert.equal(first.at, sim.elapsed);
    assert.ok(first.dirY < -.9);
    assert.equal(victim.maxHp - victim.hp, unit.stats.damage);
    assert.equal(sim.impacts.find(hit => hit.team === 'ally')?.style, troop);
    until(sim, () => sim.elapsed - first.at >= SWING_FX_TIME);
    assert.ok(!sim.swings.includes(first));
  }
});

test('one complete cast keeps base damage on an isolated enemy, with the original cast cooldown bounds', () => {
  const roster = STANDARD_HERO_POOL.map(hero => [hero, HERO_TROOPS[hero]] as const);
  for (const [hero, troop] of [...roster, ['hero-lu-bu', 'lancer'] as const]) {
    const team = hero === 'hero-lu-bu' && troop === 'lancer' ? 'enemy' : 'ally';
    const opposing = team === 'ally' ? 'enemy' : 'ally';
    const sim = new CombatSimulation({ carts, soldiers: [
      { id: 'attacker', hero, troop, team, x: 360, y: 910, maxHp: 10000 },
      { ...target, team: opposing, maxHp: 10000 },
    ] });
    const [unit, victim] = sim.soldiers;
    victim.readyAt = Infinity;
    const base = TROOP_STATS[troop];
    assert.equal(unit.stats.reach, base.reach);
    assert.equal(unit.stats.damage, base.damage);
    if (hero === 'hero-zhang-fei') {
      until(sim, () => !!unit.thunderCast);
      assert.equal(victim.maxHp - victim.hp, base.damage);
      assert.equal(sim.projectiles.length, 0);
      continue;
    }
    const shots = () => sim.projectiles.filter(shot => shot.team === team);
    until(sim, () => shots().length > 0);
    const first = shots()[0];
    assert.equal(shots().length, 1);
    assert.equal(first.kind, 'wave');
    assert.equal(first.style, attackStyle(troop, hero));
    assert.equal(first.targetId, victim.id);
    assert.equal(first.traveled, 0);
    assert.deepEqual(first.heroCast, { hero, x: unit.x, y: unit.y, ...unit.strikeDirection, projectileY: first.y,
      targetDistance: Math.hypot(victim.x - unit.x, victim.y - unit.y) });
    assert.equal(victim.hp, victim.maxHp);
    assert.ok(!sim.swings.some(swing => swing.team === team));
    const releases = new Set<Projectile>();
    const recordReleases = () => {
      for (const shot of shots()) if (shot.launchedAt === sim.elapsed) releases.add(shot);
    };
    const jade = hero === 'hero-guan-yu';
    const cooldownDeadline = unit.heroUltimate?.cooldownReadyAt;
    recordReleases();
    sim.step();
    assert.ok(first.traveled! > 0);
    until(sim, () => { recordReleases(); return victim.hp < victim.maxHp; });
    const hit = sim.impacts.find(impact => impact.team === team)!;
    assert.equal(hit.at, sim.elapsed);
    assert.equal(hit.kind, 'wave');
    assert.equal(hit.style, first.style);
    assert.equal(hit.groundY, victim.y);
    if (jade) {
      const followDamage = Math.floor(base.damage * JADE_DOUBLE_SLASH.smallDamageRatio);
      assert.equal(first.heroWave?.jadeStage, 'big');
      assert.equal(hit.skillMark, 'jade-big');
      assert.equal(hit.damage, base.damage - followDamage);
      assert.equal(victim.maxHp - victim.hp, hit.damage);
      assert.equal(unit.heroUltimate?.cooldownReadyAt, cooldownDeadline, 'first hit does not shorten CD');
      const contacts = () => sim.impacts.filter(item => item.team === team && item.targetId === victim.id && item.style === first.style);
      until(sim, () => { recordReleases(); return contacts().length >= 2; });
      assert.deepEqual(contacts().map(item => [item.targetId, item.skillMark, item.damage]), [
        [victim.id, 'jade-big', base.damage - followDamage], [victim.id, 'jade-small', followDamage],
      ]);
      assert.equal(contacts()[1].kind, 'wave');
      assert.equal(contacts()[1].at, sim.elapsed);
      assert.ok(contacts()[1].at > hit.at);
      assert.equal(unit.heroUltimate?.cooldownReadyAt, cooldownDeadline, 'second hit does not shorten CD');
    }
    assert.equal(victim.maxHp - victim.hp, base.damage);
    for (let i = 0; i < 170; i++) { sim.step(); recordReleases(); }
    const castReleases = [...releases].filter(shot => !jade || shot.heroWave?.jadeStage === 'big');
    const at = castReleases.map(shot => shot.launchedAt!);
    assert.ok(at.length >= (hero === 'hero-diao-chan' ? 2 : 4));
    if (jade) {
      const tick = (time: number) => Math.round(time / COMBAT_STEP);
      const elapsed = tick(sim.elapsed);
      assert.deepEqual([...releases].filter(shot => shot.heroWave?.jadeStage === 'small').map(shot => tick(shot.launchedAt!)),
        at.map(time => tick(time) + 4).filter(due => due <= elapsed), 'every completed cast emits exactly one follow-up four ticks later');
      assert.ok([...releases].every(shot => shot.heroWave?.jadeStage === 'big' || shot.heroWave?.jadeStage === 'small'));
    }
    const style = attackStyle(troop, hero);
    assert.ok(isHeroAttackStyle(style));
    const recovery = heroSkillCooldown(hero, unit.stats.cooldown);
    if (jade) assert.ok(recovery >= .44, 'the established Guan Yu recovery floor is 440 ms before windup');
    const minimum = recovery + (HERO_SKILLS[style].windup ?? unit.stats.windup);
    for (let i = 1; i < at.length; i++) {
      const interval = at[i] - at[i - 1];
      assert.ok(interval + 1e-8 >= minimum, hero);
      assert.ok(interval < minimum + 2 * COMBAT_STEP + 1e-8, hero);
    }
  }
});

test('normal archers still fire arrows on their original timing and apply damage only at contact', () => {
  const sim = new CombatSimulation({ carts, soldiers: [
    { id: 'archer', troop: 'archer', team: 'ally', x: 360, y: 980 }, target,
  ] });
  const [unit, victim] = sim.soldiers;
  assert.equal(unit.stats, TROOP_STATS.archer);
  const alliedArrow = () => sim.projectiles.find(shot => shot.team === 'ally');
  until(sim, () => !!alliedArrow());
  const shot = alliedArrow()!;
  assert.equal(shot.kind, 'arrow');
  assert.equal(shot.style, 'archer');
  assert.equal(victim.hp, victim.maxHp);
  until(sim, () => victim.hp < victim.maxHp);
  assert.equal(victim.maxHp - victim.hp, unit.stats.damage);
});

test('each hero plays its own PNG through successive frames without painting projectile shapes', () => {
  const draws: { image: CanvasImageSource; rect: number[] }[] = [];
  const ctx = new Proxy({
    drawImage(image: CanvasImageSource, ...rect: number[]) { draws.push({ image, rect }); },
    beginPath() { assert.fail('the hero projectile must not paint procedural art'); },
  }, { get: (obj, key) => key in obj ? Reflect.get(obj, key) : () => {} }) as unknown as CanvasRenderingContext2D;
  const wave: Projectile = { kind: 'wave', x: 400, y: 900, dirX: 0, dirY: -1, team: 'ally', targetId: 'target',
    damage: 15, speed: 580, style: 'petal', traveled: 0 };
  const styles = new Set();
  for (const hero of STANDARD_HERO_POOL) {
    const troop = HERO_TROOPS[hero];
    const style = attackStyle(troop, hero as HeroSprite);
    assert.ok(isHeroAttackStyle(style));
    styles.add(style);
    const image = {} as CanvasImageSource;
    const art = { [style]: image };
    draws.length = 0;
    drawProjectile(ctx, Object.freeze({ ...wave, style }), 1, undefined, true, art);
    drawProjectile(ctx, Object.freeze({ ...wave, style, traveled: 105 }), 1, undefined, true, art);
    assert.equal(draws.length, 2);
    assert.ok(draws.every(draw => draw.image === image));
    assert.notDeepEqual(draws[0].rect.slice(0, 2), draws[1].rect.slice(0, 2));
    assert.ok(draws[1].rect[6] > draws[0].rect[6]);
  }
  assert.equal(styles.size, 9);
});

test('only confirmed hero hits stage a footprint, recoil and burst; presentation does not mutate the hit', () => {
  const hit: SkillImpact = Object.freeze({ x: 200, y: 700, groundY: 730, at: 1, style: 'jade', team: 'ally',
    kind: 'melee', target: 'soldier', targetId: 'target', damage: 2, direction: Object.freeze({ dirX: 0, dirY: -1 }) });
  assert.ok(isSkillImpact(hit));
  assert.ok(!isSkillImpact({ ...hit, style: 'guard' }));
  assert.ok(!isSkillImpact({ ...hit, kind: 'shell' }));
  assert.equal(skillHitPose(hit, .99), undefined);
  const kick = skillHitPose(hit, 1)!;
  assert.ok(kick.dy < -5 && kick.squash > 0);
  assert.equal(skillHitPose(hit, 1.2), undefined);

  let depth = 0;
  const draw: (number | string)[][] = [];
  const ctx = new Proxy({
    save() { depth++; }, restore() { depth--; },
    translate(x: number, y: number) { draw.push(['origin', x, y]); },
    fillText(text: string) { draw.push(['number', text]); },
    fill() { draw.push(['fill']); },
  }, { get: (obj, key) => key in obj ? Reflect.get(obj, key) : () => {} }) as unknown as CanvasRenderingContext2D;
  const art = { jade: {} as CanvasImageSource };
  drawSkillGround(ctx, hit, 1, art);
  assert.deepEqual(draw[0], ['origin', 200, 730]);
  drawImpactFx(ctx, hit, 1, true, art);
  assert.ok(draw.includes(draw.find(event => event[0] === 'origin' && event[2] === 700)!));
  drawDamageNumber(ctx, {}, { ...hit, critical: true }, 1.25);
  assert.deepEqual(draw.at(-1), ['number', '2']);
  assert.equal(depth, 0);
  draw.length = 0;
  drawSkillGround(ctx, hit, 1 + SKILL_BURST_TIME + .01, art);
  drawImpactFx(ctx, hit, 1 + SKILL_BURST_TIME + .01, true, art);
  assert.deepEqual(draw, []);
});

test('melee, ranged and lord sword hits never shake the camera', () => {
  const sim = new CombatSimulation({ carts, soldiers: [] });
  const hit: SkillImpact = { x: 300, y: 700, at: 1, style: 'halberd', team: 'ally', critical: true,
    kind: 'melee', target: 'soldier', targetId: 'target', damage: 19, direction: { dirX: 0, dirY: -1 } };
  sim.impacts.push(hit, { ...hit, kind: 'arrow' }, { ...hit, kind: 'sword', target: 'cart' });
  assert.deepEqual(battleShake(sim, 1), { x: 0, y: 0 });
});

test('directional projectile impact follows the confirmed hit direction and expires', () => {
  let depth = 0;
  const rotations: number[] = [];
  const translations: number[][] = [];
  const ctx = new Proxy({
    save() { depth++; }, restore() { depth--; },
    translate(x: number, y: number) { if (depth === 1) translations.push([x, y]); },
    rotate(a: number) { if (depth === 1) rotations.push(a); },
  }, { get: (obj, key) => key in obj ? Reflect.get(obj, key) : () => {} }) as unknown as CanvasRenderingContext2D;
  const hit: SkillImpact = { kind: 'wave', x: 360, y: 750, team: 'ally', target: 'soldier', targetId: 'target',
    damage: 15, style: 'wind', at: 1, direction: { dirX: -1, dirY: 0 } };
  const art = { wind: {} as CanvasImageSource };
  drawImpactFx(ctx, hit, 1.1, true, art);
  assert.deepEqual(translations, [[360, 750]]);
  assert.equal(rotations[0], Math.PI);
  drawImpactFx(ctx, hit, 1.4, true, art);
  assert.equal(translations.length, 1);
  assert.equal(depth, 0);
});

test('attack visuals pause with the battle and fade after settlement without changing the timer', () => {
  const state = new BattleState({ carts, soldiers: [
    { id: 'attacker', team: 'ally', troop: 'archer', hero: 'hero-zhuge-liang', x: 360, y: 980 }, target,
  ] });
  state.action('start');
  state.combat.soldiers[1].readyAt = Infinity; // Isolate the projectile, not the opponent's immediate channel impacts.
  while (state.elapsed < 2 && !state.combat.projectiles.length) state.advance(COMBAT_STEP);
  const shot = state.combat.projectiles[0];
  assert.ok(shot);
  state.action('pause');
  const snapshot = { ...shot };
  const elapsed = state.elapsed;
  state.advance(.25);
  assert.equal(state.debrisTime, elapsed);
  assert.deepEqual(shot, snapshot);
  state.action('resume');
  state.combat.result = 'won';
  state.phase = 'won';
  assert.equal(state.animating, true);
  state.advance(PROJECTILE_FADE_TIME + .01);
  assert.equal(state.elapsed, elapsed);
  assert.equal(state.animating, false);
  state.action('reset');
  assert.equal(state.combat.swings.length, 0);
  assert.equal(state.combat.projectiles.length, 0);
});

test('cannon recoil starts on fire, moves the field without clipping terrain, and pauses and decays', () => {
  const state = new BattleState({ carts: { ...carts, ally: BATTLE_FORMATION.carts.ally }, soldiers: [{ ...target, y: 1040 }] });
  const cannon = () => state.combat.carts.ally.cannon!;
  const offset = () => battleShake(state.combat, state.debrisTime);
  const still = { x: 0, y: 0 };
  state.action('start');
  state.advance(COMBAT_STEP);
  assert.ok(cannon().aim);
  assert.deepEqual(offset(), still);

  for (let i = 0; i < 60 && !cannon().flash; i++) state.advance(COMBAT_STEP);
  assert.ok(cannon().flash);
  const kick = offset();
  assert.ok(kick.y > 0 && Math.hypot(kick.x, kick.y) <= 4);

  const view = { width: 390, height: 844, dpr: 2 };
  const layout = battleLayout(view);
  const terrain = {} as CanvasImageSource;
  const art: Art = { terrain };
  const translations: number[][] = [];
  const images: number[][] = [];
  let depth = 0;
  const ctx = new Proxy({
    save() { depth++; }, restore() { depth--; },
    translate(x: number, y: number) { translations.push([x, y]); },
    drawImage(_image: CanvasImageSource, ...rect: number[]) { images.push(rect); },
    createLinearGradient: () => ({ addColorStop() {} }),
  }, { get: (obj, key) => key in obj ? Reflect.get(obj, key) : () => {} }) as unknown as CanvasRenderingContext2D;
  drawField(ctx, art, state, layout, view);
  assert.deepEqual(translations[0], [layout.field.x + kick.x, layout.field.y + kick.y]);
  const [x, y, w, h] = images[0];
  const tolerance = 1e-8;
  assert.ok(x <= tolerance && y <= tolerance && x + w >= view.width - tolerance && y + h >= view.height - tolerance);
  assert.equal(depth, 0, 'field transform must not leak into the HUD');

  state.action('pause');
  state.advance(.25);
  assert.deepEqual(offset(), kick);
  state.action('resume');
  state.advance(.05);
  const tail = offset();
  assert.ok(tail.y > 0 && Math.hypot(tail.x, tail.y) < Math.hypot(kick.x, kick.y));
  state.advance(.10);
  assert.deepEqual(offset(), still);
});
