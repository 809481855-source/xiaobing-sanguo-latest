import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import type { Art, TroopSprite } from '../src/battle/art.ts';
import { SOLDIERS, TEAMS } from '../src/battle/catalog.ts';
import { collectChargeHits } from '../src/battle/combat/cavalry.ts';
import { STRIKE_TIME } from '../src/battle/combat/config.ts';
import type { Soldier } from '../src/battle/combat/model.ts';
import { BattleRoster } from '../src/battle/combat/roster.ts';
import { collectAttacks } from '../src/battle/combat/weapons.ts';
import { ATTACK_DIRECTIONS } from '../src/battle/directional-actor.ts';
import { drawField } from '../src/battle/field.ts';
import { battleLayout } from '../src/battle/layout.ts';
import { BattleState } from '../src/battle/state.ts';
import { TROOP_ATTACK_CELL as cell, TROOP_BODY_HEIGHT, TROOP_LEGACY_BODY, TROOP_RENDER_SCALE, troopAttackAtlases, troopBattleFrame, troopLegacyScale } from '../src/battle/troop-attack-atlas.ts';
import { ChallengeState } from '../src/challenge/state.ts';
import { runtimeAtlas } from '../src/battle/trimmed-atlas.ts';
import { TROOP_ATTACK_IMAGES } from '../src/resources.ts';
import { BATTLE_FORMATION } from './fixtures/battle.ts';

const take = (team: 'ally' | 'enemy' = 'ally', troop: Soldier['troop'] = 'guard') => new BattleRoster({
  carts: { ally: { ...BATTLE_FORMATION.carts.ally, cannon: undefined }, enemy: { ...BATTLE_FORMATION.carts.enemy, cannon: undefined } },
  soldiers: [{ id: 'actor', team, troop, x: 360, y: 680 }, { id: 'target', team: team === 'ally' ? 'enemy' : 'ally', troop: 'guard', x: 370, y: 670 }],
}, () => .5);
const keys = TEAMS.flatMap(team => SOLDIERS.map(troop => `${team}-${troop}` as const));
const marker = {} as CanvasImageSource;
const art: Art = { troopAttacks: Object.fromEntries(keys.map(key => [key, marker])) };
const aim = [[0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]] as const;

function checkFrame(actor: Soldier, t: number, row: number, col: number) {
  assert.deepEqual(troopBattleFrame(art, actor, t), { image: marker, sourceX: cell.w * col, sourceY: cell.h * row });
}

test('both teams and every troop type read the four phases in all eight directions', () => {
  for (const team of TEAMS) for (const troop of SOLDIERS) {
    const [actor] = take(team, troop).soldiers;
    checkFrame(actor, 0, team === 'ally' ? 0 : 4, 0);
    for (const [row, [aimX, aimY]] of aim.entries()) {
      Object.assign(actor, { mode: 'windup', targetId: 'target', aimX, aimY, swingAt: 1, strikeUntil: 0 });
      checkFrame(actor, 1 - actor.stats.windup, row, 0);
      checkFrame(actor, .98, row, 1);
      Object.assign(actor, { mode: 'idle', aimX: -aimX, aimY: -aimY,
        swingAt: undefined, strikeUntil: 1 + STRIKE_TIME, strikeDirection: { dirX: aimX, dirY: aimY } });
      checkFrame(actor, 1, row, 2);
      checkFrame(actor, 1 + STRIKE_TIME * .75, row, 3);
      checkFrame(actor, 1 + STRIKE_TIME, (row + 4) % 8, 0);
    }
    actor.mode = 'chasing';
    assert.equal(troopBattleFrame(art, actor, 2), undefined, 'march keeps the existing locomotion strip');
    actor.fallAt = 2;
    assert.equal(troopBattleFrame(art, actor, 2), undefined, 'fall takes precedence');
  }
});

test('the simulation records the direction of real melee, arrow and charge releases', () => {
  for (const troop of SOLDIERS) {
    const roster = take('ally', troop);
    const [unit, target] = roster.soldiers;
    const order = { unit, target };
    Object.assign(unit, { aimX: Math.SQRT1_2, aimY: -Math.SQRT1_2, targetId: target.id, swingAt: 1 });
    const shots: Parameters<typeof collectAttacks>[2] = [];
    const swings: Parameters<typeof collectAttacks>[3] = [];
    const damage = troop === 'cavalry' ? collectChargeHits([order], swings, 1) : collectAttacks(roster, [order], shots, swings, [], 1);
    assert.equal(unit.strikeUntil, 1 + STRIKE_TIME);
    assert.ok(unit.strikeDirection && unit.strikeDirection.dirX > 0 && unit.strikeDirection.dirY < 0);
    assert.equal(troop === 'archer' ? shots.length : damage.length, 1);
    if (troop === 'archer') assert.equal(shots[0].kind, 'arrow');
    else assert.equal(damage[0].target, target);
    unit.aimX = -1; unit.aimY = 0;
    checkFrame(unit, 1.01, 1, 2);
  }
});

test('both modes use the same eight-direction atlas and fixed foot for normal and elite troops', () => {
  const screen = { width: 390, height: 844, dpr: 1 };
  const layout = battleLayout(screen);
  const calls: { anchor: number[]; rect: number[] }[] = [];
  let anchor: number[] = [];
  const ground = [layout.field.x, layout.field.y];
  const ctx = new Proxy({
    translate: (...xy: number[]) => { anchor = xy; },
    drawImage: (image: CanvasImageSource, ...rect: number[]) => { if (image === marker) calls.push({ anchor, rect }); },
    createLinearGradient: () => ({ addColorStop() {} }), createRadialGradient: () => ({ addColorStop() {} }),
  }, { get: (object, key) => key in object ? Reflect.get(object, key) : () => {} }) as unknown as CanvasRenderingContext2D;
  const s = TROOP_RENDER_SCALE;
  const dest = [-cell.footX * s, -cell.footY * s, cell.w * s, cell.h * s];
  for (const state of [new BattleState(BATTLE_FORMATION), new ChallengeState(() => .5)]) {
    state.action('start');
    const unit = take().soldiers[0];
    // A presentation-only fixture in each actual mode. Do not advance its live roster.
    state.combat.soldiers.splice(0, state.combat.soldiers.length, unit);
    for (const elite of [true, false]) {
      unit.elite = elite;
      const scale = s * (elite ? 1.3 : 1);
      const rect = [-cell.footX * scale, -cell.footY * scale, cell.w * scale, cell.h * scale];
      for (const [index, [aimX, aimY]] of aim.entries()) {
        Object.assign(unit, { targetId: 'target', aimX, aimY, mode: 'windup', swingAt: state.elapsed + .01 });
        calls.length = 0;
        drawField(ctx, art, state, layout, screen);
        assert.equal(calls.length, 1);
        assert.deepEqual(calls[0], { anchor: ground, rect: [cell.w, cell.h * index, cell.w, cell.h,
          unit.x + rect[0], unit.y + 4 - 9 + rect[1], rect[2], rect[3]] });
      }
    }
    state.action('pause');
    state.advance(.25);
    calls.length = 0;
    drawField(ctx, art, state, layout, screen);
    assert.deepEqual(calls[0]?.rect, [cell.w, cell.h * 7, cell.w, cell.h, unit.x + dest[0], unit.y + 4 - 9 + dest[1], dest[2], dest[3]]);

    const legacy = { 'ally-guard': marker };
    unit.mode = 'chasing';
    calls.length = 0;
    drawField(ctx, legacy, state, layout, screen);
    const regularRect = calls[0].rect;
    unit.elite = true;
    calls.length = 0;
    drawField(ctx, legacy, state, layout, screen);
    assert.ok(calls[0].rect.every((value, i) => Math.abs(value - regularRect[i] * 1.3) < 1e-9));
  }
  for (const troop of SOLDIERS) {
    const { footY, topY } = TROOP_LEGACY_BODY[troop];
    assert.ok(Math.abs(troopLegacyScale(troop) * (footY - topY) - s * TROOP_BODY_HEIGHT) < 1e-9);
  }
});

test('packaging includes two palettes for all four fully directional troop types', async () => {
  assert.deepEqual(TROOP_ATTACK_IMAGES.map(([key]) => key).sort(), [...keys].sort());
  for (const [key, path] of TROOP_ATTACK_IMAGES) {
    const atlas = troopAttackAtlases[key as TroopSprite];
    assert.ok(atlas && atlas.jobs.length >= 2 && atlas.jobs.every(job => /^[0-9a-f]{32}$/.test(job)));
    const source = `assets/battle/troop-attacks/${atlas.file}`;
    assert.equal(path, runtimeAtlas(source));
    const png = await readFile(new URL(`../${source}`, import.meta.url));
    assert.equal(png.readUInt32BE(16), cell.w * cell.columns);
    assert.equal(png.readUInt32BE(20), cell.h * ATTACK_DIRECTIONS.length);
    assert.ok(png.includes('tRNS') || png[25] === 6);
  }
});
