import assert from 'node:assert/strict';
import test from 'node:test';
import type { Art } from '../src/battle/art.ts';
import { COMBAT_STEP, STRIKE_TIME } from '../src/battle/combat/config.ts';
import { BattleRoster } from '../src/battle/combat/roster.ts';
import { TROOP_DISPLAY, troopVisualFacing, troopVisuallyWalking, updateTroopDisplay } from '../src/battle/combat/troop-presentation.ts';
import { newRecruitFrame } from '../src/battle/new-recruits.ts';
import { ChallengeCombat } from '../src/challenge/combat.ts';
import { BATTLE_FORMATION } from './fixtures/battle.ts';

const sprite = {} as CanvasImageSource;
const north = {} as CanvasImageSource, northEast = {} as CanvasImageSource, south = {} as CanvasImageSource, southEast = {} as CanvasImageSource;
const art: Art = { newRecruits: { troop1: sprite }, newRecruitWalks: { troop1North: north, troop1NorthEast: northEast, troop1South: south, troop1SouthEast: southEast } };

function infantry() {
  return new BattleRoster({ ...BATTLE_FORMATION, soldiers: [] }, () => .5).spawnRecruit({ team: 'ally', troop: 'guard', x: 360, y: 820 }, 0);
}

test('brief aim and locomotion changes cannot switch the walking cel; sustained turns and a true stop can', () => {
  const unit = infantry();
  Object.assign(unit, { targetId: 'enemy', mode: 'chasing', aimX: .34, aimY: -1, walkDistance: .4 });
  updateTroopDisplay([unit], 0);
  assert.equal(newRecruitFrame(art, unit, 0)?.image, north);
  for (let i = 1; i <= 15; i++) {
    unit.aimX = i % 2 ? .46 : .34;
    unit.mode = i % 2 ? 'idle' : 'chasing';
    if (i % 2 === 0) unit.walkDistance! += .5;
    const time = i * COMBAT_STEP;
    updateTroopDisplay([unit], time);
    assert.equal(newRecruitFrame(art, unit, time)?.image, north);
  }
  unit.mode = 'chasing'; unit.aimX = 1;
  for (let i = 16; i <= 24; i++) { unit.walkDistance! += .5; updateTroopDisplay([unit], i * COMBAT_STEP); }
  assert.equal(newRecruitFrame(art, unit, 24 * COMBAT_STEP)?.image, northEast);
  unit.mode = 'idle';
  const stopped = 24 * COMBAT_STEP + TROOP_DISPLAY.stopGrace + COMBAT_STEP;
  updateTroopDisplay([unit], stopped);
  assert.equal(troopVisuallyWalking(unit, stopped), false);
  assert.equal(newRecruitFrame(art, unit, stopped)?.image, sprite);
});

test('the committed windup and release face the enemy without a one-frame turn delay', () => {
  const unit = infantry();
  updateTroopDisplay([unit], 0);
  Object.assign(unit, { targetId: 'enemy', mode: 'windup', aimX: -1, aimY: 0, swingAt: 1.13 });
  updateTroopDisplay([unit], 1);
  assert.equal(troopVisualFacing(unit, 1), 'west');
  unit.aimX = 1;
  updateTroopDisplay([unit], 1 + COMBAT_STEP);
  assert.equal(troopVisualFacing(unit, 1 + COMBAT_STEP), 'west');
  Object.assign(unit, { swingAt: undefined, strikeUntil: 1.13 + STRIKE_TIME, strikeDirection: { dirX: 0, dirY: 1 } });
  updateTroopDisplay([unit], 1.13);
  const release = newRecruitFrame(art, unit, 1.13)!;
  assert.equal(release.sourceY, 4 * release.cell.h);
  assert.equal(release.sourceX, 2 * release.cell.w);
  assert.equal(troopVisualFacing(unit, 1.13 + .12), 'south');
});

test('seeded challenge no longer oscillates between two atlas directions behind its own front line', () => {
  let seed = 1;
  const rng = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  const combat = new ChallengeCombat([], rng, true, undefined, [], { airdrop: false });
  const frames: CanvasImageSource[] = [];
  for (let i = 0; i < 570; i++) {
    combat.step();
    if (i < 560) continue;
    const following = combat.soldiers.find(unit => unit.id === 'recruit-7')!;
    assert.ok(following.lastMove && following.lastMove.y > .35);
    frames.push(newRecruitFrame(art, following, combat.elapsed)!.image);
  }
  assert.equal(frames.length, 10);
  assert.ok(frames.every(frame => frame === south), 'following infantry may continue stepping, but cannot flicker between south and southeast');
});
