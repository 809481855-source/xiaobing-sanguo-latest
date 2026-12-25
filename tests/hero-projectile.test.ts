import assert from 'node:assert/strict';
import test from 'node:test';
import { DESIGN } from '../src/battle/catalog.ts';
import { drawProjectile } from '../src/battle/attack-fx.ts';
import { COMBAT_STEP } from '../src/battle/combat/config.ts';
import { hitY } from '../src/battle/combat/damage.ts';
import type { Projectile, Soldier, SoldierSpawn } from '../src/battle/combat/model.ts';
import { CombatSimulation } from '../src/battle/combat/simulation.ts';
import { ChallengeCombat } from '../src/challenge/combat.ts';
import { BATTLE_FORMATION } from './fixtures/battle.ts';

const carts = {
  ally: { ...BATTLE_FORMATION.carts.ally, cannon: undefined },
  enemy: { ...BATTLE_FORMATION.carts.enemy, cannon: undefined },
};
const hero = { id: 'general', team: 'ally', hero: 'hero-zhuge-liang', troop: 'archer', x: 360, y: 1175 } as const;
const troop = { team: 'enemy', troop: 'guard', x: 360, y: 540 } as const;
const front = { ...troop, id: 'front', maxHp: 1 };
const rear = { ...troop, id: 'rear', y: 442, maxHp: 1000 };

function until(combat: CombatSimulation | ChallengeCombat, condition: () => boolean) {
  for (let i = 0; i < 240 && !condition(); i++) combat.step();
  assert.ok(condition(), `condition not reached at ${combat.elapsed}s`);
}

function stationary(unit: Soldier) {
  unit.stats = { ...unit.stats, moveSpeed: 0 };
  unit.readyAt = Infinity;
  return unit;
}

class ProjectileChallenge extends ChallengeCombat {
  protected override beforeAttacks() {} // Isolate the collision from level waves.
  setTargets() {
    const commander = this.commanders!.ally;
    commander.nextWaveAt = this.carts.ally.cannon!.readyAt = Infinity;
    return [front, rear].map(({ id, ...spawn }) => stationary(this.roster.spawnRecruit(spawn, 0)));
  }
}

for (const mode of ['versus', 'challenge'] as const) {
  test(`${mode}: after a lethal blue core, other already-launched cores keep flying and independently hit`, () => {
    const combat = mode === 'challenge'
      ? new ProjectileChallenge([hero], () => .5)
      : new CombatSimulation({ carts, soldiers: [hero, front, rear] }, () => .5);
    const [lead, behind] = combat instanceof ProjectileChallenge ? combat.setTargets() : combat.soldiers.slice(1).map(stationary);
    const waves = () => combat.projectiles.filter(shot => shot.heroWave?.variant === 'main' && shot.team === 'ally');
    until(combat, () => waves().length >= 2);
    const shooter = combat.soldiers.find(unit => unit.hero === hero.hero && unit.team === 'ally')!;
    const [first, second] = waves();
    assert.ok(combat.heroSkillCues.some(cue => cue.kind === 'muzzle' && cue.style === 'wind'));
    assert.ok(lead.hp > 0);
    assert.ok(waves().every(shot => shot.targetId === lead.id));
    shooter.readyAt = Infinity;
    shooter.swingAt = undefined;
    until(combat, () => !lead.hp);
    assert.ok(!combat.projectiles.includes(first));
    assert.ok(combat.projectiles.includes(second));
    const firstBurst = combat.heroSkillCues.find(cue => cue.kind === 'burst' && cue.style === 'wind')!;
    assert.ok(combat.heroSkillCues.some(cue => cue.kind === 'dissolve' && cue.style === 'wind' && !cue.core &&
      cue.x === firstBurst.x && cue.y === firstBurst.y && cue.at === firstBurst.at), 'a true hit retains only the trail');
    const before = second.y;
    combat.step();
    assert.ok(second.y < before);
    const frames: CanvasImageSource[] = [];
    const ctx = new Proxy({ drawImage: (image: CanvasImageSource) => frames.push(image) }, {
      get: (obj, key) => Reflect.get(obj, key) ?? (() => {}),
    }) as unknown as CanvasRenderingContext2D;
    const atlas = {} as CanvasImageSource;
    drawProjectile(ctx, second, 1, undefined, true, { wind: atlas });
    assert.deepEqual(frames, [atlas, atlas, atlas, atlas]);
    until(combat, () => combat.heroSkillCues.some(cue => cue.kind === 'burst' && cue.style === 'wind' && cue.y < firstBurst.y - 55));
    assert.ok(behind.hp < behind.maxHp);
  });
}

function horizontal(x: number, y: number, targetId: string, speed: number): Projectile {
  return { x, y, targetId, kind: 'wave', team: 'enemy', style: 'iron', speed, damage: 15, dirX: 1, dirY: 0 };
}

test('same-tick waves sweep in order, ignoring friendlies and an enemy already killed in that tick', () => {
  const spawn = (id: string, x: number, team: SoldierSpawn['team'], maxHp: number): SoldierSpawn =>
    ({ id, team, x, y: 800, maxHp, troop: 'guard' });
  const combat = new CombatSimulation({ carts, soldiers: [
    spawn('rear', 340, 'ally', 100), spawn('front', 180, 'ally', 1), spawn('friend', 90, 'enemy', 100),
  ] });
  const [behind, lead, friend] = combat.soldiers.map(stationary);
  const speed = 380 / COMBAT_STEP; // Traverses each body in one step: point-only collision would miss.
  for (let i = 0; i < 3; i++) combat.projectiles.push(horizontal(43, hitY(lead), lead.id, speed));
  combat.step();
  assert.equal(lead.hp, 0);
  assert.equal(behind.hp, 70);
  assert.equal(friend.hp, friend.maxHp);
  assert.deepEqual(combat.impacts.map(hit => hit.targetId), [lead.id, behind.id, behind.id]);
  assert.equal(combat.projectiles.length, 0);
});

test('a wave does not home in on a target that dodges and is reclaimed only after exiting the field', () => {
  const combat = new CombatSimulation({ carts, soldiers: [{ ...troop, id: 'dodger', team: 'ally' }] });
  const [dodger] = combat.soldiers.map(stationary);
  const shot = horizontal(43, hitY(dodger), dodger.id, 580);
  combat.projectiles.push(shot);
  dodger.y -= 125;
  until(combat, () => shot.x > DESIGN.width);
  assert.equal(shot.y, hitY(dodger) + 125);
  assert.deepEqual([shot.dirX, shot.dirY], [1, 0]);
  assert.ok(combat.projectiles.includes(shot), 'the blade tail still has room to leave the screen');
  until(combat, () => !combat.projectiles.includes(shot));
  assert.equal(dodger.hp, dodger.maxHp);
  assert.equal(combat.impacts.length, 0);
});
