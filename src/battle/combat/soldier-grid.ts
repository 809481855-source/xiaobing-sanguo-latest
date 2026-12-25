import type { Soldier } from './model.ts';
import type { ARENA } from './config.ts';

// Visual spacing for two flying lanterns; their balloons exceed their combat hit circles.
// Keep this separate from radius so targeting and damage ranges stay unchanged.
export const AIRBORNE_SEPARATION_GAP = 56;

const cell = (n: number) => Math.floor(n / 64);
// World positions (including spawn lanes) fit well within a signed 20-bit row.
const key = (x: number, y: number) => x * 1048576 + y;

/** A conservative broad phase: the caller still applies its exact circle/range test. */
export class SoldierGrid {
  maxRadius = 0;
  private readonly buckets = new Map<number, number[]>();
  private readonly cells: number[] = [];
  private readonly scratch: number[] = [];
  private collisionBits?: Uint32Array;

  readonly units: readonly Soldier[];

  constructor(units: readonly Soldier[]) {
    this.units = units;
    for (let i = 0; i < units.length; i++) {
      const unit = units[i];
      if (!unit.hp) continue;
      this.maxRadius = Math.max(this.maxRadius, unit.radius);
      this.update(i);
    }
  }

  cellOf({ x, y }: { x: number; y: number }) { return key(cell(x), cell(y)); }

  update(i: number) {
    const now = this.cellOf(this.units[i]), was = this.cells[i];
    if (was === now) return;
    if (was !== undefined) {
      const previous = this.buckets.get(was)!;
      previous.splice(previous.indexOf(i), 1);
    }
    let bucket = this.buckets.get(now);
    if (!bucket) this.buckets.set(now, bucket = []);
    bucket.push(i);
    this.cells[i] = now;
  }

  /** Reuses its output. Consume the candidates before querying this grid again. */
  nearby(x: number, y: number, radius: number) {
    const out = this.scratch;
    out.length = 0;
    const right = cell(x + radius), bottom = cell(y + radius), top = cell(y - radius);
    for (let col = cell(x - radius); col <= right; col++) for (let row = top; row <= bottom; row++) {
      const bucket = this.buckets.get(key(col, row));
      if (bucket) for (const i of bucket) out.push(i);
    }
    return out;
  }

  /** Query a fixed neighborhood for the whole current cell, so small pushes need no requery. */
  collisionCandidates(unit: Soldier, after: number) {
    const x = cell(unit.x), y = cell(unit.y);
    const range = (unit.radius + this.maxRadius) * .92;
    const rings = Math.ceil((unit.airborne ? Math.max(range, AIRBORNE_SEPARATION_GAP) : range) / 64);
    const out = this.scratch;
    out.length = 0;
    // This grid is reused for both separation passes. Collect membership without sorting each query,
    // but enumerate the exact original ascending roster order (including after a cell crossing).
    const first = Math.max(0, (after + 1) >> 5);
    const bits = this.collisionBits ??= new Uint32Array(Math.ceil(this.units.length / 32));
    bits.fill(0, first);
    for (let col = x - rings; col <= x + rings; col++) for (let row = y - rings; row <= y + rings; row++) {
      const bucket = this.buckets.get(key(col, row));
      if (!bucket) continue;
      for (let k = 0; k < bucket.length; k++) {
        const i = bucket[k];
        if (i > after) bits[i >>> 5] |= 1 << (i & 31);
      }
    }
    for (let word = first; word < bits.length; word++) {
      for (let mask = bits[word]; mask; mask &= mask - 1) {
        out.push(word * 32 + 31 - Math.clz32(mask & -mask));
      }
    }
    return out;
  }
}

export function separateSoldiers(units: readonly Soldier[], arena: typeof ARENA) {
  const active = units.filter(unit => unit.hp && !unit.entry && !unit.knockback);
  // The grid avoids distant pairs; sparse tiny scenes have cheaper direct traversal.
  const grid = active.length >= 12 ? new SoldierGrid(active) : undefined;
  const pushPair = (a: Soldier, b: Soldier) => {
    // Ground and flying bodies occupy different collision layers.
    if (!!a.airborne !== !!b.airborne) return false;
    const dx = b.x - a.x, dy = b.y - a.y;
    const baseGap = (a.radius + b.radius) * .92;
    const gap = a.airborne && b.airborne ? Math.max(baseGap, AIRBORNE_SEPARATION_GAP) : baseGap;
    const squared = dx * dx + dy * dy;
    if (squared >= gap * gap) return false;
    const d = Math.sqrt(squared);
    const push = Math.min(4, (gap - d) * .5);
    const nx = d > 1e-6 ? dx / d : a.id < b.id ? 1 : -1;
    const ny = d > 1e-6 ? dy / d : 0;
    const fixedA = a.hero || a.anchored, fixedB = b.hero || b.anchored;
    if (!fixedA) {
      a.x = Math.max(arena.left, Math.min(arena.right, a.x - nx * push * (fixedB ? 2 : 1)));
      a.y = Math.max(arena.top, Math.min(arena.bottom, a.y - ny * push * (fixedB ? 2 : 1)));
    }
    if (!fixedB) {
      b.x = Math.max(arena.left, Math.min(arena.right, b.x + nx * push * (fixedA ? 2 : 1)));
      b.y = Math.max(arena.top, Math.min(arena.bottom, b.y + ny * push * (fixedA ? 2 : 1)));
    }
    return true;
  };
  // Preserve both original passes and the order of pairs even when a push crosses a cell.
  for (let pass = 0; pass < 2; pass++) for (let i = 0; i < active.length; i++) {
    const a = active[i];
    if (!grid) {
      for (let j = i + 1; j < active.length; j++) pushPair(a, active[j]);
      continue;
    }
    let last = i, changed: boolean;
    do {
      changed = false;
      const before = grid.cellOf(a);
      for (const j of grid.collisionCandidates(a, last)) {
        last = j;
        if (!pushPair(a, active[j])) continue;
        grid.update(j);
        if (grid.cellOf(a) !== before) { grid.update(i); changed = true; break; }
      }
    } while (changed);
  }
}
