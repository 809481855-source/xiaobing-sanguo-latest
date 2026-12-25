import assert from 'node:assert/strict';
import test from 'node:test';
import { ARENA, COMBAT_STEP } from '../src/battle/combat/config.ts';
import { hitY } from '../src/battle/combat/damage.ts';
import { heroCastSocket } from '../src/battle/combat/hero-skill-origin.ts';
import { heroDirection, THUNDER_CHANNEL } from '../src/battle/combat/hero-skill-rules.ts';
import type { Damage, Formation, HeroSkillCue, SoldierSpawn } from '../src/battle/combat/model.ts';
import { BattleRoster } from '../src/battle/combat/roster.ts';
import { CombatSimulation } from '../src/battle/combat/simulation.ts';
import { advanceThunderChannels, startThunderChannel } from '../src/battle/combat/thunder-channel.ts';
import { drawHeroSkillCue } from '../src/battle/hero-skill-fx.ts';
import { GENERAL_SCALE, heroAtlasRenderScale } from '../src/battle/hero-attack-atlas.ts';
import { heroAttackColumn, heroBattleFacing } from '../src/battle/hero-sprite.ts';
import { BattleState } from '../src/battle/state.ts';
import { BATTLE_FORMATION } from './fixtures/battle.ts';

const carts = {
  ally: { ...BATTLE_FORMATION.carts.ally, cannon: undefined },
  enemy: { ...BATTLE_FORMATION.carts.enemy, cannon: undefined },
};
const chainOf = (sim: CombatSimulation) => sim.heroSkillCues.find(c => c.kind === 'chain');
function until(sim: CombatSimulation, condition: () => boolean, max = 60) {
  for (let i = 0; i < max && !condition(); i++) sim.step();
  assert.ok(condition());
}
function freezeOthers(sim: CombatSimulation) {
  for (const unit of sim.soldiers.slice(1)) {
    unit.readyAt = Infinity;
    unit.stats = { ...unit.stats, moveSpeed: 0 };
  }
}
function formation(team: 'ally' | 'enemy' = 'ally', count = 17): Formation {
  const opponent = team === 'ally' ? 'enemy' : 'ally';
  const unit = (id: string, side: 'ally' | 'enemy', x: number, y: number): SoldierSpawn =>
    ({ id, x, y, maxHp: 5000, team: side, troop: 'guard' });
  const enemies = Array.from({ length: count }, (_, i) => unit(`enemy-${i}`, opponent, 100 + (i % 6) * 104, 480 + Math.floor(i / 6) * 106));
  // There are 16 troops before the lone general, so the general must not bypass the cap.
  if (count >= 17) enemies[count - 1].hero = 'hero-cao-cao';
  return { carts, soldiers: [
    { ...unit('caster', team, 365, 900), hero: 'hero-zhang-fei' },
    ...enemies, unit('friend', team, 450, 790),
  ] };
}

for (const side of ['ally', 'enemy'] as const) test(`${side}: thunder holds for 5 seconds, pulses 10 times into at most 15 enemies, then cools down for 2 seconds`, () => {
  const sim = new CombatSimulation(formation(side));
  freezeOthers(sim);
  const caster = sim.soldiers[0];
  until(sim, () => !!chainOf(sim));
  const start = sim.elapsed;
  const end = start + 5;
  assert.equal(caster.thunderCast?.until, end);
  assert.equal(caster.readyAt, end + 2);
  assert.equal(heroAttackColumn(caster, start + 1), 2);
  const pulseTimes: number[] = [];
  let muzzleStarts = 0;
  while (sim.elapsed < end - 1e-8) {
    const cue = chainOf(sim);
    assert.equal(cue?.at, sim.elapsed);
    assert.equal(cue.nodes.length, 15);
    assert.equal(sim.projectiles.length, 0);
    assert.equal(sim.soldiers.at(-1)?.hp, 5000);
    assert.equal(sim.soldiers.at(-2)?.hp, 5000);
    const hits = sim.impacts.filter(hit => hit.at === sim.elapsed && hit.style === 'thunder');
    if (hits.length) {
      pulseTimes.push(sim.elapsed);
      assert.equal(hits.length, 15);
      assert.equal(new Set(hits.map(hit => hit.targetId)).size, 15);
      assert.ok(hits.every(hit => hit.team === side && hit.damage === caster.stats.damage));
    }
    muzzleStarts += sim.heroSkillCues.filter(c => c.kind === 'muzzle' && c.at === sim.elapsed).length;
    sim.step();
  }
  assert.equal(pulseTimes.length, 10);
  pulseTimes.forEach((time, i) => assert.ok(Math.abs(time - start - i * .5) < 1e-8));
  assert.equal(muzzleStarts, 1);
  assert.equal(chainOf(sim), undefined);
  assert.equal(caster.thunderCast, undefined);
  assert.equal(heroAttackColumn(caster, sim.elapsed), 3);
  assert.equal(heroAttackColumn(caster, end + .18), 0);
  while (sim.elapsed < caster.readyAt - COMBAT_STEP) {
    sim.step();
    assert.equal(chainOf(sim), undefined);
  }
  until(sim, () => !!chainOf(sim));
  assert.ok(sim.elapsed >= end + 2 - 1e-8);
});

test('both teams draw the chain from the raised spear tip at every facing, without moving the damage origin', () => {
  const directions = [[0,-1],[1,-1],[1,0],[1,1],[0,1],[-1,1],[-1,0],[-1,-1]] as const;
  const tips = [[46,-122],[49,-107],[34,-117],[-7,-107],[-30,-120],[-40,-115],[-32,-116],[-42,-125]] as const;
  const scale = GENERAL_SCALE * heroAtlasRenderScale('hero-zhang-fei');
  for (const team of ['ally', 'enemy'] as const) for (const [i, [dx, dy]] of directions.entries()) {
    for (const distance of [32, 130]) {
      const roster = new BattleRoster(formation(team, 1));
      const [caster, target] = roster.soldiers;
      const far = distance / Math.hypot(dx, dy);
      Object.assign(target, { x: caster.x + dx * far, y: caster.y + dy * far });
      const facing = heroDirection(caster, target, { dirX: 0, dirY: -1 });
      const endpoint = { x: target.x, y: hitY(target) };
      const origin = heroCastSocket({ hero: 'hero-zhang-fei', x: caster.x, y: caster.y, ...facing, targetDistance: distance });
      const damage: Damage[] = [], cues: HeroSkillCue[] = [];
      startThunderChannel(caster, target, 1);
      advanceThunderChannels(roster, damage, cues, 1, ARENA);
      const chain = cues.find(cue => cue.kind === 'chain');
      const muzzle = cues.find(cue => cue.kind === 'muzzle');
      assert.ok(chain && muzzle);
      assert.deepEqual(chain.nodes, [endpoint]);
      const [tipX, tipY] = tips[i];
      assert.ok(Math.abs(chain.x - caster.x - tipX * scale) < 1e-9);
      assert.ok(Math.abs(chain.y - caster.y - tipY * scale) < 1e-9);
      assert.deepEqual([muzzle.x, muzzle.y], [chain.x, chain.y]);
      assert.equal(damage.length, 1);
      assert.equal(damage[0].target, target);
      const hit = heroDirection(origin, endpoint, facing);
      assert.ok(Math.abs(damage[0].direction!.dirX - hit.dirX) < 1e-9);
      assert.ok(Math.abs(damage[0].direction!.dirY - hit.dirY) < 1e-9);
      const released = heroBattleFacing(caster, 1);
      caster.targetId = target.id;
      caster.aimX = -dx; caster.aimY = -dy;
      const end = 1 + THUNDER_CHANNEL.duration;
      const after: Damage[] = [], afterCues: HeroSkillCue[] = [];
      advanceThunderChannels(roster, after, afterCues, end, ARENA);
      assert.deepEqual([after.length, afterCues.length], [0, 0]);
      assert.equal(heroAttackColumn(caster, end), 3);
      assert.equal(heroBattleFacing(caster, end), released);
      assert.notEqual(heroBattleFacing(caster, end + .18), released);
      assert.equal(caster.readyAt, end + THUNDER_CHANNEL.cooldown);
    }
  }
});

test('a running chain updates live endpoints and fills a gap without hitting a cart through the line', () => {
  const sim = new CombatSimulation(formation());
  freezeOthers(sim);
  // Use a compact grid that remains connected when any one link is lost.
  for (const [i, target] of sim.soldiers.slice(1, -1).entries()) {
    target.x = 100 + (i % 6) * 78;
    target.y = 480 + Math.floor(i / 6) * 80;
  }
  // A dead former link gets replaced. Preserve the endpoint of a moving live link.
  until(sim, () => !!chainOf(sim));
  const caster = sim.soldiers[0], ids = [...caster.thunderCast!.targets];
  const dead = sim.soldiers.find(unit => unit.id === ids[0])!;
  const moving = sim.soldiers.find(unit => unit.id === ids[1])!;
  dead.hp = 0;
  moving.x += 6;
  sim.step();
  assert.equal(chainOf(sim)?.nodes.length, 15);
  assert.ok(!caster.thunderCast?.targets.includes(dead.id));
  assert.ok(caster.thunderCast?.targets.some(id => !ids.includes(id)));
  assert.ok(chainOf(sim)?.nodes.some(p => p.x === moving.x && p.y === hitY(moving)));
  assert.equal(sim.carts.enemy.hp, sim.carts.enemy.maxHp);
  caster.hp = 0;
  sim.step();
  assert.equal(chainOf(sim), undefined);
});

test('pause holds the chain and damage, reset drops it, and rendering uses authored textures for every link', () => {
  const state = new BattleState(formation('ally', 3));
  state.action('start');
  freezeOthers(state.combat);
  for (let i = 0; i < 60 && !chainOf(state.combat); i++) state.advance(COMBAT_STEP);
  const cue = chainOf(state.combat)!;
  assert.ok(cue);
  state.action('pause');
  const snapshot = structuredClone(state.combat.soldiers.map(u => [u.hp, u.thunderCast]));
  state.advance(.25);
  assert.equal(chainOf(state.combat), cue);
  assert.deepEqual(state.combat.soldiers.map(u => [u.hp, u.thunderCast]), snapshot);
  const thunder = {} as CanvasImageSource, muzzle = {} as CanvasImageSource;
  const draws: CanvasImageSource[] = [];
  const ctx = new Proxy({ drawImage(image: CanvasImageSource) { draws.push(image); } },
    { get: (target, key) => Reflect.get(target, key) ?? (() => {}) }) as unknown as CanvasRenderingContext2D;
  drawHeroSkillCue(ctx, { thunder, muzzle }, cue as HeroSkillCue, cue.at);
  assert.deepEqual(draws, [thunder, thunder, thunder, muzzle]);
  state.action('reset');
  assert.equal(chainOf(state.combat), undefined);
  assert.equal(THUNDER_CHANNEL.maxTargets, 15);
});

test('Zhang Fei links at the 200-unit boundary, then drops a moving target outside it before the next pulse', () => {
  const setup = formation('ally', 3);
  const [, first, edge, remote] = setup.soldiers;
  Object.assign(first, { x: 330, y: 700 });
  Object.assign(edge, { x: 530, y: 700 });
  Object.assign(remote, { x: 650, y: 465 });
  const sim = new CombatSimulation(setup);
  freezeOthers(sim);
  until(sim, () => !!chainOf(sim));
  const [caster, nearUnit, edgeUnit, remoteUnit] = sim.soldiers;
  assert.deepEqual(caster.thunderCast!.targets, [nearUnit.id, edgeUnit.id]);
  assert.equal(THUNDER_CHANNEL.hopReach, 200);
  const edgeHP = edgeUnit.hp;
  edgeUnit.x += 1;
  const nextPulse = caster.thunderCast!.nextPulseAt;
  sim.step();
  assert.equal(chainOf(sim)?.nodes.length, 1);
  assert.deepEqual(caster.thunderCast!.targets, [nearUnit.id]);
  until(sim, () => sim.elapsed >= nextPulse - 1e-8);
  assert.equal(edgeUnit.hp, edgeHP);
  assert.equal(remoteUnit.hp, remoteUnit.maxHp);
});
