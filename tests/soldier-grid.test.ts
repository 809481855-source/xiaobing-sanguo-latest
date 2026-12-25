import assert from 'node:assert/strict';
import test from 'node:test';
import { ARENA } from '../src/battle/combat/config.ts';
import type { CombatBoard, Soldier } from '../src/battle/combat/model.ts';
import { separateSoldiers, SoldierGrid } from '../src/battle/combat/soldier-grid.ts';
import { nearbyOpponent } from '../src/battle/combat/targeting.ts';

// Reference: the original roster order, two passes, and unrestricted pair scan.
function allPairs(units: Soldier[]) {
  for (let pass = 0; pass < 2; pass++) for (let i = 0; i < units.length; i++) {
    const a = units[i];
    if (!a.hp || a.entry || a.knockback) continue;
    for (let j = i + 1; j < units.length; j++) {
      const b = units[j];
      if (!b.hp || b.entry || b.knockback) continue;
      const dx = b.x - a.x, dy = b.y - a.y, gap = (a.radius + b.radius) * .92;
      const d2 = dx * dx + dy * dy;
      if (d2 >= gap * gap) continue;
      const d = Math.sqrt(d2), push = Math.min(4, (gap - d) * .5);
      const nx = d > 1e-6 ? dx / d : a.id < b.id ? 1 : -1, ny = d > 1e-6 ? dy / d : 0;
      for (const [unit, other, sign] of [[a, b, -1], [b, a, 1]] as const) {
        if (unit.hero) continue;
        unit.x = Math.max(ARENA.left, Math.min(ARENA.right, unit.x + sign * nx * push * (other.hero ? 2 : 1)));
        unit.y = Math.max(ARENA.top, Math.min(ARENA.bottom, unit.y + sign * ny * push * (other.hero ? 2 : 1)));
      }
    }
  }
}

function fixture(seed: number, count = 62) {
  const rand = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  return Array.from({ length: count }, (_, i) => ({
    id: 'soldier-' + i, team: i % 2 ? 'ally' : 'enemy', kind: 'soldier',
    x: i % 9 === 0 ? 64 : 40 + rand() * 200,
    y: i % 9 === 0 ? 448 : 400 + rand() * 260,
    radius: 6 + rand() * 35, hp: i % 17 ? 100 : 0,
    hero: i % 8 === 0 ? 'hero-cao-cao' : undefined,
    entry: i % 13 === 0 ? { startY: 0, merged: false } : undefined,
    knockback: i % 23 === 0 ? { at: 0 } : undefined,
  } as Soldier));
}

test('grid separation matches original positions for overlapping, pinned and cross-cell pairs', () => {
  for (let seed = 1; seed <= 40; seed++) for (const count of [8, 62]) {
    const grid = fixture(seed, count), reference = structuredClone(grid);
    for (let i = 0; i < 4; i++) {
      separateSoldiers(grid, ARENA);
      allPairs(reference);
      assert.deepEqual(grid.map(u => [u.x, u.y]), reference.map(u => [u.x, u.y]), 'seed ' + seed + ', step ' + i);
    }
  }
});

test('spatial proximity preserves target priority, range and equal-distance ID ties', () => {
  for (let seed = 1; seed <= 10; seed++) {
    const units = fixture(seed), grid = new SoldierGrid(units);
    const board = { teams: { ally: units.filter(u => u.team === 'ally'), enemy: units.filter(u => u.team === 'enemy') } } as unknown as CombatBoard;
    for (const unit of units) for (const range of [0, 14, 42, 98, 222]) for (const tier of [undefined, 'troop', 'hero'] as const)
      assert.equal(nearbyOpponent(board, unit, range, tier, grid), nearbyOpponent(board, unit, range, tier));
  }
});
