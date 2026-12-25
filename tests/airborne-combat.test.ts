import assert from 'node:assert/strict';
import test from 'node:test';
import { applyDamage, damageAfterDefense } from '../src/battle/combat/damage.ts';
import { BattleRoster } from '../src/battle/combat/roster.ts';
import { BATTLE_FORMATION } from './fixtures/battle.ts';

function target(airborne: boolean) {
  const roster = new BattleRoster({
    carts: { ally: { ...BATTLE_FORMATION.carts.ally, cannon: undefined } },
    soldiers: [{ id: 'target', team: 'enemy', troop: 'archer', x: 360, y: 680, airborne }],
  }, () => .5);
  return roster.soldiers[0];
}

test('airborne soldiers ignore other melee damage but remain vulnerable to ranged attacks', () => {
  const unit = target(true);
  assert.equal(unit.airborne, true, 'spawn must preserve the air classification');
  const before = unit.hp;
  const melee = { target: unit, kind: 'melee', team: 'ally', amount: 7 } as const;
  assert.equal(damageAfterDefense(melee, 1), 0);
  const impacts: Parameters<typeof applyDamage>[1] = [], deaths: Parameters<typeof applyDamage>[2] = [];
  applyDamage([melee], impacts, deaths, [], 1, () => .5);
  assert.equal(unit.hp, before);
  assert.equal(impacts.length, 0);
  for (const kind of ['arrow', 'wave', 'shell', 'sword'] as const) {
    applyDamage([{ target: unit, kind, team: 'ally', amount: 1 }], impacts, deaths, [], 1, () => .5);
  }
  assert.equal(unit.hp, before - 4);
  assert.equal(impacts.length, 4);
});

test('ordinary ground soldiers retain existing melee damage', () => {
  const unit = target(false), before = unit.hp;
  applyDamage([{ target: unit, kind: 'melee', team: 'ally', amount: 7 }], [], [], [], 1, () => .5);
  assert.equal(unit.hp, before - 7);
});
test('both teams preserve ground-melee and ranged targeting eligibility', async () => {
  const { canEngage } = await import('../src/battle/combat/airborne.ts');
  const { nearbyOpponent, soldierTarget, enemyTier } = await import('../src/battle/combat/targeting.ts');
  for (const team of ['ally', 'enemy'] as const) {
    const other = team === 'ally' ? 'enemy' : 'ally';
    const roster = new BattleRoster({
      carts: { ally: { ...BATTLE_FORMATION.carts.ally, cannon: undefined }, enemy: { ...BATTLE_FORMATION.carts.enemy, cannon: undefined } },
      soldiers: [
        { id: 'melee', team, troop: 'guard', x: 360, y: 700 },
        { id: 'ranged', team, troop: 'archer', x: 365, y: 700 },
        { id: 'air', team: other, troop: 'archer', x: 360, y: 680, airborne: true },
        { id: 'ground', team: other, troop: 'guard', x: 395, y: 680 },
      ],
    }, () => .5);
    const [melee, ranged, air, ground] = roster.soldiers;
    assert.equal(canEngage(melee, air), false);
    assert.equal(canEngage(ranged, air), true);
    assert.equal(canEngage(melee, ground), true);
    assert.equal(nearbyOpponent(roster, melee, 80)?.id, 'ground');
    assert.equal(nearbyOpponent(roster, ranged, 80)?.id, 'air');
    assert.equal(soldierTarget(roster, melee)?.id, 'ground');
    ground.hp = 0;
    assert.equal(enemyTier(roster, team, melee), 'cart');
    assert.equal(soldierTarget(roster, melee)?.kind, 'cart');
    assert.equal(soldierTarget(roster, ranged)?.id, 'air');
  }
});

test('ordinary cavalry can hit airborne targets with melee and charge', async () => {
  const { collectAttacks } = await import('../src/battle/combat/weapons.ts');
  const { collectChargeHits } = await import('../src/battle/combat/cavalry.ts');
  const roster = new BattleRoster({
    carts: { ally: { ...BATTLE_FORMATION.carts.ally, cannon: undefined } },
    soldiers: [
      { id: 'ground', team: 'ally', troop: 'cavalry', x: 360, y: 700 },
      { id: 'air', team: 'enemy', troop: 'archer', x: 360, y: 680, airborne: true },
    ],
  }, () => .5);
  const [ground, air] = roster.soldiers;
  ground.swingAt = 0;
  const direct = collectAttacks(roster, [{ unit: ground, target: air }], [], [], [], 1);
  assert.equal(direct.length, 1);
  assert.equal(direct[0].style, 'cavalry');
  assert.ok(damageAfterDefense(direct[0], 1) > 0);
  const charge = collectChargeHits([{ unit: ground, target: air }], [], 1);
  assert.equal(charge.length, 1);
  assert.ok(damageAfterDefense(charge[0], 1) > 0);
});
test('air and ground bodies use separate collision layers', async () => {
  const { separateSoldiers } = await import('../src/battle/combat/soldier-grid.ts');
  const { ARENA } = await import('../src/battle/combat/config.ts');
  const roster = new BattleRoster({
    carts: { ally: { ...BATTLE_FORMATION.carts.ally, cannon: undefined } },
    soldiers: [
      { id: 'ground', team: 'ally', troop: 'guard', x: 360, y: 700 },
      { id: 'air', team: 'enemy', troop: 'archer', x: 360, y: 700, airborne: true },
    ],
  }, () => .5);
  const [ground, air] = roster.soldiers;
  separateSoldiers(roster.soldiers, ARENA);
  assert.deepEqual([ground.x, ground.y, air.x, air.y], [360, 700, 360, 700]);
  air.airborne = false;
  separateSoldiers(roster.soldiers, ARENA);
  assert.notEqual(ground.x, air.x, 'ground bodies should still separate');
});
test('versus and challenge enforce ground-melee, ranged and cavalry rules in real combat', async () => {
  const { CombatSimulation } = await import('../src/battle/combat/simulation.ts');
  const { createBattleFormation } = await import('../src/battle/combat/formation.ts');
  const { ChallengeCombat } = await import('../src/challenge/combat.ts');
  for (const mode of ['versus', 'challenge'] as const) {
    for (const troop of ['guard', 'archer', 'cavalry'] as const) {
      const lineup = [
        { id: 'attacker', team: 'ally', troop, x: 360, y: 750, anchored: true },
        { id: 'flying-target', team: 'enemy', troop: 'guard', x: 360, y: 700, airborne: true, anchored: true, maxHp: 1000 },
      ] as const;
      const formation = createBattleFormation(() => .5, null);
      const combat = mode === 'versus'
        ? new CombatSimulation({ ...formation, soldiers: lineup, deploymentTime: 0, generalInterval: undefined,
            command: undefined, carts: { ally: { ...formation.carts.ally, cannon: undefined }, enemy: { ...formation.carts.enemy, cannon: undefined } } }, () => .5)
        : new ChallengeCombat(lineup, () => .5);
      if (combat.commanders) {
        combat.commanders.ally.nextWaveAt = Infinity;
        if (combat.commanders.ally.lord) {
          combat.commanders.ally.lord.nextHealAt = Infinity;
        }
      }
      combat.carts.ally.cannon = undefined;
      const air = combat.soldiers.find(unit => unit.id === 'flying-target')!;
      const attacker = combat.soldiers.find(unit => unit.id === 'attacker')!;
      air.readyAt = Infinity;
      for (let i = 0; i < 200; i++) combat.step();
      assert.equal(air.airborne, true, `${mode} keeps airborne marker`);
      if (troop === 'guard') {
        assert.equal(air.hp, air.maxHp, `${mode}: melee cannot hit air`);
        assert.notEqual(attacker.targetId, air.id, `${mode}: melee must not lock air`);
      } else {
        assert.ok(air.hp < air.maxHp, `${mode}: ${troop} attacks must hit air`);
      }
    }
  }
});

test('scheduled recruits preserve explicit air classification on both entry paths and teams', () => {
  for (const team of ['ally', 'enemy'] as const) {
    const roster = new BattleRoster({
      carts: { ally: { ...BATTLE_FORMATION.carts.ally, cannon: undefined }, enemy: { ...BATTLE_FORMATION.carts.enemy, cannon: undefined } },
      soldiers: [],
    }, () => .5);
    const count = roster.summon(team, [
      { troop: 'archer', x: 300, y: 700, airborne: true },
      { troop: 'archer', x: 400, airborne: true },
      { troop: 'guard', x: 500, airborne: false },
      { troop: 'guard', x: 600 },
    ], 10, 0);
    assert.equal(count, 4);
    assert.deepEqual(roster.teams[team].map(unit => unit.airborne), [true, true, false, undefined]);
    assert.equal(roster.teams[team][0].entry, undefined);
    assert.ok(roster.teams[team][1].entry);
    assert.equal(damageAfterDefense({ target: roster.teams[team][0], kind: 'melee', team: team === 'ally' ? 'enemy' : 'ally', amount: 5 }, 1), 0);
    assert.equal(damageAfterDefense({ target: roster.teams[team][1], kind: 'melee', team: team === 'ally' ? 'enemy' : 'ally', amount: 5 }, 1), 0);
  }
});
