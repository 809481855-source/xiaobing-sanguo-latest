import assert from 'node:assert/strict';
import test from 'node:test';
import { ARENA } from '../src/battle/combat/config.ts';
import type { Soldier } from '../src/battle/combat/model.ts';
import { AIRBORNE_SEPARATION_GAP, separateSoldiers } from '../src/battle/combat/soldier-grid.ts';

function unit(id: string, x: number, y: number, airborne = true): Soldier {
  return { id, x, y, airborne, radius: 10, hp: 100, team: 'ally' } as Soldier;
}

test('lanterns spread over their visual width with both small and grid-sized rosters', () => {
  for (const count of [2, 12]) {
    const units = [unit('a', 120, 600), unit('b', 155, 600)];
    // Additional units are distant and must not affect the pair.
    for (let i = 2; i < count; i++) units.push(unit('other' + i, 400 + i * 20, 950, false));
    const before = Math.abs(units[1].x - units[0].x);
    for (let i = 0; i < 20; i++) separateSoldiers(units, ARENA);
    const after = Math.hypot(units[1].x - units[0].x, units[1].y - units[0].y);
    assert.ok(after > before + 15, `${count}: ${after}`);
    assert.ok(after >= AIRBORNE_SEPARATION_GAP - .01, `${count}: ${after}`);
    assert.equal(units[0].radius, 10);
  }
});

test('overlapping lanterns spread deterministically and remain inside the arena at the edge', () => {
  const initial = Array.from({ length: 8 }, (_, i) => unit('air' + i, ARENA.left, ARENA.top));
  initial[1].team = 'enemy';
  const a = structuredClone(initial), b = structuredClone(initial);
  for (let i = 0; i < 50; i++) { separateSoldiers(a, ARENA); separateSoldiers(b, ARENA); }
  assert.deepEqual(a.map(u => [u.x, u.y]), b.map(u => [u.x, u.y]));
  assert.ok(new Set(a.map(u => `${u.x},${u.y}`)).size > 4);
  for (const u of a) assert.ok(u.x >= ARENA.left && u.x <= ARENA.right && u.y >= ARENA.top && u.y <= ARENA.bottom);
});

test('air and ground do not push each other and ground spacing remains unchanged', () => {
  const air = unit('air', 360, 700), ground = unit('ground', 360, 700, false);
  separateSoldiers([air, ground], ARENA);
  assert.deepEqual([air.x, air.y, ground.x, ground.y], [360, 700, 360, 700]);
  const ground2 = unit('ground2', 390, 700, false);
  separateSoldiers([ground, ground2], ARENA);
  assert.deepEqual([ground.x, ground2.x], [360, 390]);
});

test('a group of lanterns disperses and still attacks in the shared combat loop', async () => {
  const { CombatSimulation } = await import('../src/battle/combat/simulation.ts');
  const { createBattleFormation } = await import('../src/battle/combat/formation.ts');
  const { BattleRoster } = await import('../src/battle/combat/roster.ts');
  const formation = createBattleFormation(() => .5, null);
  const sim = new CombatSimulation({ ...formation, soldiers: [], deploymentTime: 0, generalInterval: undefined, command: undefined,
    carts: { ally: { ...formation.carts.ally, cannon: undefined }, enemy: { ...formation.carts.enemy, cannon: undefined } } }, () => .5);
  for (const side of ['ally', 'enemy'] as const) {
    const commander = sim.commanders?.[side];
    if (commander) { commander.nextWaveAt = Infinity; if (commander.lord) commander.lord.nextSwordAt = Infinity; }
  }
  const roster = (sim as unknown as { roster: InstanceType<typeof BattleRoster> }).roster;
  const enemy = roster.spawnRecruit({ team: 'enemy', troop: 'guard', x: 360, y: 650, anchored: true }, 0);
  enemy.hp = enemy.maxHp = 10000; enemy.readyAt = Infinity;
  const lanterns = Array.from({ length: 4 }, () => roster.spawnRecruit({ team: 'ally', troop: 'archer', x: 360, y: 730 }, 0));
  for (let i = 0; i < 150; i++) sim.step();
  assert.ok(enemy.hp < 10000, 'lanterns must still fire at ground enemies');
  assert.ok(new Set(lanterns.map(u => `${Math.round(u.x)},${Math.round(u.y)}`)).size === 4);
  const spread = Math.max(...lanterns.flatMap(a => lanterns.map(b => Math.hypot(a.x - b.x, a.y - b.y))));
  assert.ok(spread > 50, `group did not spread: ${spread}`);
});
