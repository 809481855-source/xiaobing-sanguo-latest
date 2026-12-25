import assert from 'node:assert/strict';
import test from 'node:test';
import { BattleRoster } from '../src/battle/combat/roster.ts';
import { moveSoldiers } from '../src/battle/combat/movement.ts';
import { squadAssignments, squadFlankDirection } from '../src/battle/combat/squad-tactics.ts';
import { BATTLE_FORMATION } from './fixtures/battle.ts';
import type { SoldierSpawn } from '../src/battle/combat/model.ts';

const carts = { ally: { ...BATTLE_FORMATION.carts.ally, cannon: undefined }, enemy: { ...BATTLE_FORMATION.carts.enemy, cannon: undefined } };
const soldier = (id: string, team: 'ally' | 'enemy', x: number, y: number): SoldierSpawn => ({ id, team, troop: 'guard', x, y });
const roster = (...soldiers: SoldierSpawn[]) => new BattleRoster({ soldiers, carts }, () => .5);

test('both sides spread melee assignments over enemies and cap attackers per target', () => {
  for (const team of ['ally', 'enemy'] as const) {
    const other = team === 'ally' ? 'enemy' : 'ally';
    const board = roster(...Array.from({ length: 7 }, (_, i) => soldier(`a${i}`, team, 250 + i * 8, 850)),
      ...Array.from({ length: 3 }, (_, i) => soldier(`b${i}`, other, 270 + i * 100, 700)));
    const assignments = squadAssignments(board);
    const chosen = board.teams[team].map(unit => assignments.get(unit));
    for (const enemy of board.teams[other]) assert.ok(chosen.filter(target => target === enemy).length <= 2);
    assert.equal(new Set(chosen.filter(Boolean)).size, 3);
    assert.equal(chosen.filter(target => !target).length, 1);
  }
});

test('reserves stage rather than attack the last troop or skip to the cart, then fill freed slots', () => {
  const board = roster(...Array.from({ length: 5 }, (_, i) => soldier(`a${i}`, 'ally', 300 + i * 15, 850)), soldier('b', 'enemy', 330, 700));
  const before = board.teams.ally.map(unit => [unit.x, unit.y]);
  const first = moveSoldiers(board, 1);
  assert.equal(first.attacks.filter(order => order.unit.team === 'ally').length, 2);
  assert.equal(board.teams.ally.filter(unit => unit.targetId === 'b').length, 2);
  const reserve = board.teams.ally.find(unit => !unit.targetId)!;
  assert.ok(reserve && reserve.mode === 'chasing');
  assert.notDeepEqual([reserve.x, reserve.y], before[board.teams.ally.indexOf(reserve)]);
  board.teams.ally.find(unit => unit.targetId === 'b')!.hp = 0;
  moveSoldiers(board, 1.1);
  assert.equal(board.teams.ally.filter(unit => unit.hp && unit.targetId === 'b').length, 2);
  assert.ok(board.teams.ally.every(unit => unit.targetId !== board.carts.enemy?.id));
});

test('melee units steer around a friendly fighter blocking their route', () => {
  const board = roster(soldier('rear', 'ally', 360, 900), soldier('front', 'ally', 360, 850), soldier('target', 'enemy', 360, 700));
  const [rear, front] = board.teams.ally;
  const target = board.teams.enemy[0];
  front.targetId = target.id;
  const direction = squadFlankDirection(rear, target, board.teams.ally)!;
  assert.ok(direction && Math.abs(direction.x) > .4 && direction.y < 0);
  front.x += 150;
  assert.equal(squadFlankDirection(rear, target, board.teams.ally), undefined);
});

test('existing engaged windup is preserved and ranged soldiers retain original targeting', () => {
  const board = roster(soldier('front', 'ally', 350, 740), soldier('second', 'ally', 370, 740), soldier('rear', 'ally', 360, 900), soldier('enemy', 'enemy', 360, 700),
    { id: 'bow', team: 'ally', troop: 'archer', x: 300, y: 900 });
  const front = board.teams.ally.find(unit => unit.id === 'front')!;
  front.targetId = 'enemy'; front.swingAt = 2;
  const choices = squadAssignments(board);
  assert.equal(choices.get(front)?.id, 'enemy');
  assert.equal(choices.has(board.teams.ally.find(unit => unit.id === 'bow')!), false);
  moveSoldiers(board, 1);
  assert.equal(front.swingAt, 2);
});


test('units still entering do not reserve slots ahead of fighters already on the field', () => {
  const board = roster(soldier('arrival', 'ally', 360, 820), soldier('field', 'ally', 350, 830), soldier('enemy', 'enemy', 360, 700));
  const arrival = board.teams.ally[0];
  arrival.entry = { startY: 1100, mergeY: 900, destination: { x: 360, y: 800 }, merged: true };
  const assignments = squadAssignments(board);
  assert.equal(assignments.has(arrival), false);
  assert.equal(assignments.get(board.teams.ally[1])?.id, 'enemy');
});

test('steering blends to direct pursuit across the edge of a teammate corridor', () => {
  const board = roster(soldier('rear', 'ally', 360, 900), soldier('front', 'ally', 360, 850), soldier('target', 'enemy', 360, 700));
  const [rear, front] = board.teams.ally;
  const target = board.teams.enemy[0];
  front.targetId = target.id;
  const boundary = rear.x + rear.radius + front.radius + 18;
  const intents = [-25, -12, -1, -.4, .4].map(offset => {
    front.x = boundary + offset;
    return squadFlankDirection(rear, target, board.teams.ally) ?? { x: 0, y: -1 };
  });
  assert.ok(Math.abs(intents[0].x) > Math.abs(intents[1].x));
  assert.ok(Math.abs(intents[1].x) > Math.abs(intents[2].x));
  assert.ok(Math.abs(intents[3].x - intents[4].x) < .01, 'a fractional movement no longer flips a full sidestep on and off');
  for (const intent of intents) assert.ok(Math.abs(Math.hypot(intent.x, intent.y) - 1) < 1e-8, 'march speed is unchanged');
});
