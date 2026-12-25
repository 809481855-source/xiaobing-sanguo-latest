import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const root = new URL('../assets/battle/new-troops/', import.meta.url);

test('new troop candidate atlases retain their eight-direction layouts', async () => {
  const manifest = JSON.parse((await readFile(new URL('manifest.json', root), 'utf8')).replace(/^\uFEFF/, ''));
  assert.equal(manifest.status, 'test-only-integrated');
  assert.deepEqual(manifest.directions, ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west']);
  assert.equal(manifest.frames.length, 4);
  const units = Object.values(manifest.units);
  assert.equal(units.filter(unit => unit.kind === 'ordinary').length, 5);
  assert.equal(units.filter(unit => unit.kind === 'elite').length, 2);
  for (const unit of units) {
    const bytes = await readFile(new URL(unit.file, root));
    assert.deepEqual(bytes.subarray(0, 8), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), unit.file);
    assert.equal(bytes.readUInt32BE(16), unit.cell[0] * 4, `${unit.file} width`);
    assert.equal(bytes.readUInt32BE(20), unit.cell[1] * 8, `${unit.file} height`);
    assert.ok(unit.foot[0] >= 0 && unit.foot[0] < unit.cell[0], unit.file);
    assert.ok(unit.foot[1] >= 0 && unit.foot[1] < unit.cell[1], unit.file);
  }
});


import { createPlayerCombatSetup } from '../src/battle/combat/formation.ts';
import { BattleRoster } from '../src/battle/combat/roster.ts';
import { BATTLE_FORMATION } from './fixtures/battle.ts';
import { newRecruitFrame } from '../src/battle/new-recruits.ts';
import type { Art } from '../src/battle/art.ts';

test('both sides use five ordinary identities; only scheduled enemies use the two elite identities', () => {
  for (const team of ['ally', 'enemy'] as const) {
    const roster = new BattleRoster({ ...createPlayerCombatSetup([]), allowEnemyEliteRecruits: true }, () => .5);
    const spawn = (troop: 'guard' | 'lancer' | 'archer' | 'cavalry', elite = false) =>
      roster.spawnRecruit({ troop, team, x: 360, y: 800 }, 0, undefined, { elite });
    const ordinary = [spawn('guard'), spawn('guard'), spawn('archer'), spawn('archer'), spawn('cavalry')];
    assert.deepEqual(ordinary.map(unit => unit.recruitKind), ['troop1', 'troop3', 'troop2', 'troop4', 'troop5']);
    assert.equal(ordinary[2].airborne, true);
    assert.equal(ordinary[3].airborne, undefined);
    const elite = team === 'enemy' ? [spawn('archer', true), spawn('cavalry', true)] : [];
    assert.deepEqual(elite.map(unit => unit.recruitKind), team === 'enemy' ? ['elite1', 'elite2'] : []);
    assert.ok(elite.every(unit => unit.stats.weapon.kind === 'melee' && !unit.airborne));
    const marker = {} as CanvasImageSource;
    const art: Art = { newRecruits: Object.fromEntries([...ordinary, ...elite].map(unit => [unit.recruitKind, marker])) };
    for (const unit of [...ordinary, ...elite]) {
      unit.mode = 'chasing';
      assert.ok(newRecruitFrame(art, unit, 0), `${unit.recruitKind} is visible while moving`);
      unit.fallAt = 1; unit.hp = 0;
      assert.ok(newRecruitFrame(art, unit, 1), `${unit.recruitKind} does not revert to old art on fall`);
    }
    assert.equal(newRecruitFrame(art, ordinary[2], 0)?.cell.h, 168);
  }
});

import { CombatSimulation } from '../src/battle/combat/simulation.ts';
import { ChallengeCombat } from '../src/challenge/combat.ts';
import { STRIKE_TIME } from '../src/battle/combat/config.ts';

test('versus and challenge deploy the same allied new recruits', () => {
  const versus = new CombatSimulation(BATTLE_FORMATION, () => .5);
  const challenge = new ChallengeCombat(BATTLE_FORMATION.soldiers.filter(unit => unit.team === 'ally'), () => .5);
  while (versus.elapsed < 3) { versus.step(); challenge.step(); }
  const kinds = (sim: typeof versus | typeof challenge) => sim.soldiers.filter(unit => unit.team === 'ally' && unit.recruitedAt !== undefined).map(unit => unit.recruitKind);
  assert.ok(kinds(versus).length > 0);
  assert.deepEqual(kinds(versus), kinds(challenge));
});

test('new directional frames use each atlas dimensions and lock the strike direction', () => {
  const roster = new BattleRoster({ ...BATTLE_FORMATION, soldiers: [] }, () => .5);
  const unit = roster.spawnRecruit({ troop: 'archer', team: 'ally', x: 360, y: 800 }, 0, undefined, { elite: false });
  const marker = {} as CanvasImageSource;
  const art: Art = { newRecruits: { troop2: marker } };
  Object.assign(unit, { mode: 'idle', targetId: 'target', aimX: -1, aimY: 0, strikeUntil: 1 + STRIKE_TIME, strikeDirection: { dirX: 1, dirY: 0 } });
  const frame = newRecruitFrame(art, unit, 1)!;
  assert.equal(frame.image, marker);
  assert.deepEqual(frame.cell, { w: 184, h: 168, footX: 92, footY: 142 });
  assert.equal(frame.sourceX, 184 * 2);
  assert.equal(frame.sourceY, 168 * 2);
  assert.equal(newRecruitFrame(art, unit, 1 + STRIKE_TIME * .75)!.sourceX, 184 * 3);
});

test('north walk uses a real strip, preserves the pivot and freezes with simulation distance', () => {
  const roster = new BattleRoster({ ...BATTLE_FORMATION, soldiers: [] }, () => .5);
  const unit = roster.spawnRecruit({ troop: 'lancer', team: 'ally', x: 360, y: 800 }, 0, undefined, { elite: false });
  const standing = {} as CanvasImageSource, walking = {} as CanvasImageSource;
  const art: Art = { newRecruits: { troop1: standing }, newRecruitWalks: { troop1North: walking } };
  Object.assign(unit, { mode: 'chasing', aimX: 0, aimY: -1, walkDistance: 0 });
  for (const [distance, col] of [[0, 0], [8, 1], [16, 2], [24, 3], [32, 0]]) {
    unit.walkDistance = distance;
    const frame = newRecruitFrame(art, unit, 10)!;
    assert.equal(frame.image, walking);
    assert.equal(frame.sourceX, col * 184);
    assert.deepEqual(frame.cell, { w: 184, h: 152, footX: 92, footY: 126 });
    assert.deepEqual(newRecruitFrame(art, unit, 20), frame, 'unchanged distance does not advance the cycle');
  }
  unit.aimX = 1; unit.aimY = 0;
  assert.equal(newRecruitFrame(art, unit, 20)!.image, standing, 'unavailable directions keep their original frames');
  unit.aimX = 0; unit.aimY = -1; unit.mode = 'windup'; unit.swingAt = 21;
  assert.equal(newRecruitFrame(art, unit, 20.9)!.image, standing, 'attacks do not use walking cels');
});

test('troop1 north-east walk uses its own four frames and switches back to attack', () => {
  const standing = {} as CanvasImageSource, walking = {} as CanvasImageSource;
  const art: Art = { newRecruits: { troop1: standing }, newRecruitWalks: { troop1NorthEast: walking } };
  for (const team of ['ally', 'enemy'] as const) {
    const roster = new BattleRoster({ ...BATTLE_FORMATION, soldiers: [] }, () => .5);
    const unit = roster.spawnRecruit({ troop: 'lancer', team, x: 360, y: 800 }, 0, undefined, { elite: false });
    Object.assign(unit, { mode: 'chasing', aimX: 1, aimY: -1, walkDistance: 0 });
    for (let col = 0; col < 4; col++) {
      unit.walkDistance = col * 8;
      const frame = newRecruitFrame(art, unit, 2)!;
      assert.equal(frame.image, walking);
      assert.equal(frame.sourceX, col * 184);
      assert.deepEqual(frame.cell, { w: 184, h: 152, footX: 92, footY: 126 });
      assert.deepEqual(newRecruitFrame(art, unit, 3), frame, 'paused distance keeps the same frame');
    }
    unit.aimX = 1; unit.aimY = 0;
    assert.equal(newRecruitFrame(art, unit, 2)!.image, standing, 'an unavailable east image falls back to standing');
    unit.aimX = 1; unit.aimY = -1; unit.mode = 'windup'; unit.swingAt = 3;
    assert.equal(newRecruitFrame(art, unit, 2.9)!.image, standing);
  }
});

test('troop1 east walk uses four frames for both teams and falls back when attacking', () => {
  const standing = {} as CanvasImageSource, walking = {} as CanvasImageSource;
  const art: Art = { newRecruits: { troop1: standing }, newRecruitWalks: { troop1East: walking } };
  for (const team of ['ally', 'enemy'] as const) {
    const roster = new BattleRoster({ ...BATTLE_FORMATION, soldiers: [] }, () => .5);
    const unit = roster.spawnRecruit({ troop: 'lancer', team, x: 360, y: 800 }, 0, undefined, { elite: false });
    Object.assign(unit, { mode: 'chasing', aimX: 1, aimY: 0, walkDistance: 0 });
    for (let col = 0; col < 4; col++) {
      unit.walkDistance = col * 8;
      const frame = newRecruitFrame(art, unit, 2)!;
      assert.equal(frame.image, walking);
      assert.equal(frame.sourceX, col * 184);
      assert.deepEqual(frame.cell, { w: 184, h: 152, footX: 92, footY: 126 });
      assert.deepEqual(newRecruitFrame(art, unit, 3), frame, 'unchanged distance freezes the cycle');
    }
    unit.aimX = 1; unit.aimY = 1;
    assert.equal(newRecruitFrame(art, unit, 2)!.image, standing, 'an unavailable southeast image falls back to standing');
    unit.aimY = 0; unit.mode = 'windup'; unit.swingAt = 3;
    assert.equal(newRecruitFrame(art, unit, 2.9)!.image, standing);
  }
});

test('troop1 southeast walk uses four frames for both teams and switches back to attack', () => {
  const standing = {} as CanvasImageSource, walking = {} as CanvasImageSource;
  const art: Art = { newRecruits: { troop1: standing }, newRecruitWalks: { troop1SouthEast: walking } };
  for (const team of ['ally', 'enemy'] as const) {
    const roster = new BattleRoster({ ...BATTLE_FORMATION, soldiers: [] }, () => .5);
    const unit = roster.spawnRecruit({ troop: 'lancer', team, x: 360, y: 800 }, 0, undefined, { elite: false });
    Object.assign(unit, { mode: 'chasing', aimX: 1, aimY: 1, walkDistance: 0 });
    for (let col = 0; col < 4; col++) {
      unit.walkDistance = col * 8;
      const frame = newRecruitFrame(art, unit, 2)!;
      assert.equal(frame.image, walking);
      assert.equal(frame.sourceX, col * 184);
      assert.deepEqual(frame.cell, { w: 184, h: 152, footX: 92, footY: 126 });
      assert.deepEqual(newRecruitFrame(art, unit, 3), frame);
    }
    unit.aimX = -1; unit.aimY = 1;
    assert.equal(newRecruitFrame(art, unit, 2)!.image, standing);
    unit.aimX = 1; unit.mode = 'windup'; unit.swingAt = 3;
    assert.equal(newRecruitFrame(art, unit, 2.9)!.image, standing);
  }
});

test('troop1 southwest walk uses four frames for both teams and falls back to attack', () => {
  const standing = {} as CanvasImageSource, walking = {} as CanvasImageSource;
  const art: Art = { newRecruits: { troop1: standing }, newRecruitWalks: { troop1SouthWest: walking } };
  for (const team of ['ally', 'enemy'] as const) {
    const roster = new BattleRoster({ ...BATTLE_FORMATION, soldiers: [] }, () => .5);
    const unit = roster.spawnRecruit({ troop: 'lancer', team, x: 360, y: 800 }, 0, undefined, { elite: false });
    Object.assign(unit, { mode: 'chasing', aimX: -1, aimY: 1, walkDistance: 0 });
    for (let col = 0; col < 4; col++) {
      unit.walkDistance = col * 8;
      const frame = newRecruitFrame(art, unit, 2)!;
      assert.equal(frame.image, walking);
      assert.equal(frame.sourceX, col * 184);
      assert.deepEqual(frame.cell, { w: 184, h: 152, footX: 92, footY: 126 });
      assert.deepEqual(newRecruitFrame(art, unit, 3), frame);
    }
    unit.aimX = -1; unit.aimY = 0;
    assert.equal(newRecruitFrame(art, unit, 2)!.image, standing);
    unit.aimY = 1; unit.mode = 'windup'; unit.swingAt = 3;
    assert.equal(newRecruitFrame(art, unit, 2.9)!.image, standing);
  }
});

test('troop1 west walk uses four frames for both teams and switches back to attack', () => {
  const standing = {} as CanvasImageSource, walking = {} as CanvasImageSource;
  const art: Art = { newRecruits: { troop1: standing }, newRecruitWalks: { troop1West: walking } };
  for (const team of ['ally', 'enemy'] as const) {
    const roster = new BattleRoster({ ...BATTLE_FORMATION, soldiers: [] }, () => .5);
    const unit = roster.spawnRecruit({ troop: 'lancer', team, x: 360, y: 800 }, 0, undefined, { elite: false });
    Object.assign(unit, { mode: 'chasing', aimX: -1, aimY: 0, walkDistance: 0 });
    for (let col = 0; col < 4; col++) {
      unit.walkDistance = col * 8;
      const frame = newRecruitFrame(art, unit, 2)!;
      assert.equal(frame.image, walking);
      assert.equal(frame.sourceX, col * 184);
      assert.deepEqual(frame.cell, { w: 184, h: 152, footX: 92, footY: 126 });
      assert.deepEqual(newRecruitFrame(art, unit, 3), frame);
    }
    unit.aimX = -1; unit.aimY = -1;
    assert.equal(newRecruitFrame(art, unit, 2)!.image, standing);
    unit.aimY = 0; unit.mode = 'windup'; unit.swingAt = 3;
    assert.equal(newRecruitFrame(art, unit, 2.9)!.image, standing);
  }
});

test('troop1 northwest walk uses four frames for both teams and switches back to attack', () => {
  const standing = {} as CanvasImageSource, walking = {} as CanvasImageSource;
  const art: Art = { newRecruits: { troop1: standing }, newRecruitWalks: { troop1NorthWest: walking } };
  for (const team of ['ally', 'enemy'] as const) {
    const roster = new BattleRoster({ ...BATTLE_FORMATION, soldiers: [] }, () => .5);
    const unit = roster.spawnRecruit({ troop: 'lancer', team, x: 360, y: 800 }, 0, undefined, { elite: false });
    Object.assign(unit, { mode: 'chasing', aimX: -1, aimY: -1, walkDistance: 0 });
    for (let col = 0; col < 4; col++) {
      unit.walkDistance = col * 8;
      const frame = newRecruitFrame(art, unit, 2)!;
      assert.equal(frame.image, walking);
      assert.equal(frame.sourceX, col * 184);
      assert.deepEqual(frame.cell, { w: 184, h: 152, footX: 92, footY: 126 });
      assert.deepEqual(newRecruitFrame(art, unit, 3), frame);
    }
    unit.aimX = 0; unit.aimY = -1;
    assert.equal(newRecruitFrame(art, unit, 2)!.image, standing);
    unit.aimX = -1; unit.mode = 'windup'; unit.swingAt = 3;
    assert.equal(newRecruitFrame(art, unit, 2.9)!.image, standing);
  }
});

test('south walk uses its own source for both teams without changing attack pivots', () => {
  const marker = {} as CanvasImageSource, walking = {} as CanvasImageSource;
  const art: Art = { newRecruits: { troop1: marker }, newRecruitWalks: { troop1South: walking } };
  for (const team of ['ally', 'enemy'] as const) {
    const roster = new BattleRoster({ ...BATTLE_FORMATION, soldiers: [] }, () => .5);
    const unit = roster.spawnRecruit({ troop: 'lancer', team, x: 360, y: 800 }, 0, undefined, { elite: false });
    Object.assign(unit, { mode: 'chasing', aimX: 0, aimY: 1, walkDistance: 16 });
    const frame = newRecruitFrame(art, unit, 2)!;
    assert.equal(frame.image, walking);
    assert.equal(frame.sourceX, 2 * 184);
    assert.equal(frame.sourceY, 0);
    assert.deepEqual(frame.cell, { w: 184, h: 152, footX: 92, footY: 126 });
    unit.mode = 'windup'; unit.swingAt = 3;
    assert.equal(newRecruitFrame(art, unit, 2.9)!.image, marker);
  }
});

test('purple and crossbow north/south use their respective walk strips', () => {
  for (const team of ['ally', 'enemy'] as const) {
    const roster = new BattleRoster({ ...BATTLE_FORMATION, soldiers: [] }, () => .5);
    const spawn = (troop: 'guard' | 'archer') => roster.spawnRecruit({ troop, team, x: 360, y: 800 }, 0, undefined, { elite: false });
    spawn('guard'); const purple = spawn('guard');
    spawn('archer'); const crossbow = spawn('archer');
    const standing = {} as CanvasImageSource;
    const markers = { troop3North: {} as CanvasImageSource, troop3South: {} as CanvasImageSource,
      troop4North: {} as CanvasImageSource, troop4South: {} as CanvasImageSource };
    const art: Art = { newRecruits: { troop3: standing, troop4: standing }, newRecruitWalks: markers };
    for (const [unit, north, south] of [[purple, markers.troop3North, markers.troop3South], [crossbow, markers.troop4North, markers.troop4South]] as const) {
      Object.assign(unit, { mode: 'chasing', aimX: 0, aimY: -1, walkDistance: 24 });
      const n = newRecruitFrame(art, unit, 1)!;
      assert.equal(n.image, north); assert.equal(n.sourceX, 3 * 184);
      assert.deepEqual(n.cell, { w: 184, h: 152, footX: 92, footY: 126 });
      unit.aimY = 1;
      const s = newRecruitFrame(art, unit, 1)!;
      assert.equal(s.image, south); assert.equal(s.sourceX, 3 * 184);
      unit.aimX = 1; unit.aimY = 0;
      assert.equal(newRecruitFrame(art, unit, 1)!.image, standing, 'unchecked sides do not use wrong walk strip');
      unit.aimX = 0; unit.aimY = -1; unit.mode = 'windup'; unit.swingAt = 2;
      assert.equal(newRecruitFrame(art, unit, 1.9)!.image, standing, 'windup uses attack atlas');
    }
  }
});

test('purple recruit northeast walks in four frames for both teams but attacks with its combat atlas', () => {
  const standing = {} as CanvasImageSource, walking = {} as CanvasImageSource;
  const art: Art = { newRecruits: { troop3: standing }, newRecruitWalks: { troop3NorthEast: walking } };
  for (const team of ['ally', 'enemy'] as const) {
    const roster = new BattleRoster({ ...BATTLE_FORMATION, soldiers: [] }, () => .5);
    roster.spawnRecruit({ troop: 'guard', team, x: 360, y: 800 }, 0, undefined, { elite: false });
    const unit = roster.spawnRecruit({ troop: 'guard', team, x: 360, y: 800 }, 0, undefined, { elite: false });
    assert.equal(unit.recruitKind, 'troop3');
    Object.assign(unit, { mode: 'chasing', aimX: 1, aimY: -1, walkDistance: 0 });
    for (let col = 0; col < 4; col++) {
      unit.walkDistance = col * 8;
      const frame = newRecruitFrame(art, unit, 2)!;
      assert.equal(frame.image, walking); assert.equal(frame.sourceX, col * 184);
      assert.deepEqual(frame.cell, { w: 184, h: 152, footX: 92, footY: 126 });
      assert.deepEqual(newRecruitFrame(art, unit, 3), frame);
    }
    unit.aimY = 0; assert.equal(newRecruitFrame(art, unit, 2)!.image, standing);
    unit.aimY = -1; unit.mode = 'windup'; unit.swingAt = 3;
    assert.equal(newRecruitFrame(art, unit, 2.9)!.image, standing);
  }
});

test('purple recruit east walks in four frames for both teams and returns to its combat atlas', () => {
  const standing = {} as CanvasImageSource, walking = {} as CanvasImageSource;
  const art: Art = { newRecruits: { troop3: standing }, newRecruitWalks: { troop3East: walking } };
  for (const team of ['ally', 'enemy'] as const) {
    const roster = new BattleRoster({ ...BATTLE_FORMATION, soldiers: [] }, () => .5);
    roster.spawnRecruit({ troop: 'guard', team, x: 360, y: 800 }, 0, undefined, { elite: false });
    const unit = roster.spawnRecruit({ troop: 'guard', team, x: 360, y: 800 }, 0, undefined, { elite: false });
    assert.equal(unit.recruitKind, 'troop3');
    Object.assign(unit, { mode: 'chasing', aimX: 1, aimY: 0, walkDistance: 0 });
    for (let col = 0; col < 4; col++) {
      unit.walkDistance = col * 8;
      const frame = newRecruitFrame(art, unit, 2)!;
      assert.equal(frame.image, walking); assert.equal(frame.sourceX, col * 184);
      assert.deepEqual(frame.cell, { w: 184, h: 152, footX: 92, footY: 126 });
      assert.deepEqual(newRecruitFrame(art, unit, 3), frame);
    }
    unit.aimY = 1; assert.equal(newRecruitFrame(art, unit, 2)!.image, standing);
    unit.aimY = 0; unit.mode = 'windup'; unit.swingAt = 3;
    assert.equal(newRecruitFrame(art, unit, 2.9)!.image, standing);
  }
});

test('purple recruit southeast walks in four frames for both teams and returns to its combat atlas', () => {
  const standing = {} as CanvasImageSource, walking = {} as CanvasImageSource;
  const art: Art = { newRecruits: { troop3: standing }, newRecruitWalks: { troop3SouthEast: walking } };
  for (const team of ['ally', 'enemy'] as const) {
    const roster = new BattleRoster({ ...BATTLE_FORMATION, soldiers: [] }, () => .5);
    roster.spawnRecruit({ troop: 'guard', team, x: 360, y: 800 }, 0, undefined, { elite: false });
    const unit = roster.spawnRecruit({ troop: 'guard', team, x: 360, y: 800 }, 0, undefined, { elite: false });
    assert.equal(unit.recruitKind, 'troop3');
    Object.assign(unit, { mode: 'chasing', aimX: 1, aimY: 1, walkDistance: 0 });
    for (let col = 0; col < 4; col++) {
      unit.walkDistance = col * 8;
      const frame = newRecruitFrame(art, unit, 2)!;
      assert.equal(frame.image, walking); assert.equal(frame.sourceX, col * 184);
      assert.deepEqual(frame.cell, { w: 184, h: 152, footX: 92, footY: 126 });
      assert.deepEqual(newRecruitFrame(art, unit, 3), frame);
    }
    unit.aimX = -1; assert.equal(newRecruitFrame(art, unit, 2)!.image, standing);
    unit.aimX = 1; unit.mode = 'windup'; unit.swingAt = 3;
    assert.equal(newRecruitFrame(art, unit, 2.9)!.image, standing);
  }
});

test('purple recruit southwest walks in four frames for both teams and returns to its combat atlas', () => {
  const standing = {} as CanvasImageSource, walking = {} as CanvasImageSource;
  const art: Art = { newRecruits: { troop3: standing }, newRecruitWalks: { troop3SouthWest: walking } };
  for (const team of ['ally', 'enemy'] as const) {
    const roster = new BattleRoster({ ...BATTLE_FORMATION, soldiers: [] }, () => .5);
    roster.spawnRecruit({ troop: 'guard', team, x: 360, y: 800 }, 0, undefined, { elite: false });
    const unit = roster.spawnRecruit({ troop: 'guard', team, x: 360, y: 800 }, 0, undefined, { elite: false });
    assert.equal(unit.recruitKind, 'troop3');
    Object.assign(unit, { mode: 'chasing', aimX: -1, aimY: 1, walkDistance: 0 });
    for (let col = 0; col < 4; col++) {
      unit.walkDistance = col * 8;
      const frame = newRecruitFrame(art, unit, 2)!;
      assert.equal(frame.image, walking); assert.equal(frame.sourceX, col * 184);
      assert.deepEqual(frame.cell, { w: 184, h: 152, footX: 92, footY: 126 });
      assert.deepEqual(newRecruitFrame(art, unit, 3), frame);
    }
    unit.aimY = 0; assert.equal(newRecruitFrame(art, unit, 2)!.image, standing);
    unit.aimY = 1; unit.mode = 'windup'; unit.swingAt = 3;
    assert.equal(newRecruitFrame(art, unit, 2.9)!.image, standing);
  }
});

test('purple recruit west walks in four frames for both teams and returns to its combat atlas', () => {
  const standing = {} as CanvasImageSource, walking = {} as CanvasImageSource;
  const art: Art = { newRecruits: { troop3: standing }, newRecruitWalks: { troop3West: walking } };
  for (const team of ['ally', 'enemy'] as const) {
    const roster = new BattleRoster({ ...BATTLE_FORMATION, soldiers: [] }, () => .5);
    roster.spawnRecruit({ troop: 'guard', team, x: 360, y: 800 }, 0, undefined, { elite: false });
    const unit = roster.spawnRecruit({ troop: 'guard', team, x: 360, y: 800 }, 0, undefined, { elite: false });
    assert.equal(unit.recruitKind, 'troop3');
    Object.assign(unit, { mode: 'chasing', aimX: -1, aimY: 0, walkDistance: 0 });
    for (let col = 0; col < 4; col++) {
      unit.walkDistance = col * 8;
      const frame = newRecruitFrame(art, unit, 2)!;
      assert.equal(frame.image, walking); assert.equal(frame.sourceX, col * 184);
      assert.deepEqual(frame.cell, { w: 184, h: 152, footX: 92, footY: 126 });
      assert.deepEqual(newRecruitFrame(art, unit, 3), frame);
    }
    unit.aimY = -1; assert.equal(newRecruitFrame(art, unit, 2)!.image, standing);
    unit.aimY = 0; unit.mode = 'windup'; unit.swingAt = 3;
    assert.equal(newRecruitFrame(art, unit, 2.9)!.image, standing);
  }
});

test('purple recruit northwest walks in four frames for both teams and returns to its combat atlas', () => {
  const standing = {} as CanvasImageSource, walking = {} as CanvasImageSource;
  const art: Art = { newRecruits: { troop3: standing }, newRecruitWalks: { troop3NorthWest: walking } };
  for (const team of ['ally', 'enemy'] as const) {
    const roster = new BattleRoster({ ...BATTLE_FORMATION, soldiers: [] }, () => .5);
    roster.spawnRecruit({ troop: 'guard', team, x: 360, y: 800 }, 0, undefined, { elite: false });
    const unit = roster.spawnRecruit({ troop: 'guard', team, x: 360, y: 800 }, 0, undefined, { elite: false });
    assert.equal(unit.recruitKind, 'troop3');
    Object.assign(unit, { mode: 'chasing', aimX: -1, aimY: -1, walkDistance: 0 });
    for (let col = 0; col < 4; col++) {
      unit.walkDistance = col * 8;
      const frame = newRecruitFrame(art, unit, 2)!;
      assert.equal(frame.image, walking); assert.equal(frame.sourceX, col * 184);
      assert.deepEqual(frame.cell, { w: 184, h: 152, footX: 92, footY: 126 });
      assert.deepEqual(newRecruitFrame(art, unit, 3), frame);
    }
    unit.aimX = 1; assert.equal(newRecruitFrame(art, unit, 2)!.image, standing);
    unit.aimX = -1; unit.mode = 'windup'; unit.swingAt = 3;
    assert.equal(newRecruitFrame(art, unit, 2.9)!.image, standing);
  }
});

test('lantern never uses walk frames; spear elite still uses reviewed strips', () => {
  const standing = {} as CanvasImageSource;
  const markers = { elite2North: {} as CanvasImageSource, elite2South: {} as CanvasImageSource };
  const art: Art = { newRecruits: { troop2: standing, elite2: standing }, newRecruitWalks: markers };
  for (const team of ['ally', 'enemy'] as const) {
    const roster = new BattleRoster({ ...createPlayerCombatSetup([]), allowEnemyEliteRecruits: true }, () => .5);
    const lantern = roster.spawnRecruit({ troop: 'archer', team, x: 360, y: 800, airborne: false }, 0);
    const elite = roster.spawnRecruit({ troop: 'lancer', team: 'enemy', x: 360, y: 800 }, 0, undefined, { elite: true });
    assert.equal(lantern.recruitKind, 'troop2'); assert.equal(elite.recruitKind, 'elite2');
    Object.assign(lantern, { mode: 'chasing', aimX: 0, aimY: 1, walkDistance: 16 });
    let f = newRecruitFrame(art, lantern, 1)!;
    assert.equal(lantern.airborne, true, 'this identity cannot be converted to ground');
    assert.equal(f.image, standing); assert.equal(f.sourceX, 0);
    lantern.walkDistance += 30; assert.deepEqual(newRecruitFrame(art, lantern, 1), f);
    assert.deepEqual(f.cell, { w: 184, h: 168, footX: 92, footY: 142 });
    lantern.aimY = -1; assert.equal(newRecruitFrame(art, lantern, 1)!.image, standing, 'unreviewed north keeps original art');
    Object.assign(elite, { mode: 'chasing', aimX: 0, aimY: -1, walkDistance: 8 });
    f = newRecruitFrame(art, elite, 1)!;
    assert.equal(f.image, markers.elite2North); assert.equal(f.sourceX, 184);
    assert.deepEqual(f.cell, { w: 184, h: 152, footX: 92, footY: 126 });
    elite.aimY = 1; assert.equal(newRecruitFrame(art, elite, 1)!.image, markers.elite2South);
    elite.mode = 'windup'; elite.swingAt = 2; assert.equal(newRecruitFrame(art, elite, 1.9)!.image, standing);
  }
});

test('airborne lantern never selects a walking strip in any of the eight directions', () => {
  const standing = {} as CanvasImageSource;
  const art: Art = { newRecruits: { troop2: standing } };
  for (const team of ['ally', 'enemy'] as const) {
    const roster = new BattleRoster({ ...createPlayerCombatSetup([]), allowEnemyEliteRecruits: true }, () => .5);
    const lantern = roster.spawnRecruit({ troop: 'archer', team, x: 360, y: 800 }, 0);
    assert.equal(lantern.recruitKind, 'troop2'); assert.equal(lantern.airborne, true);
    for (const [aimX, aimY] of [[0,-1],[1,-1],[1,0],[1,1],[0,1],[-1,1],[-1,0],[-1,-1]]) {
      Object.assign(lantern, { mode: 'chasing', aimX, aimY, walkDistance: 0 });
      const first = newRecruitFrame(art, lantern, 2)!;
      assert.equal(first.image, standing); assert.equal(first.sourceX, 0);
      lantern.walkDistance = 32;
      assert.deepEqual(newRecruitFrame(art, lantern, 3), first);
    }
  }
});

test('new walk sheets have four cells and preserve each character canvas size', async () => {
  for (const [file, height] of [['elite2-walk-north.png', 152], ['elite2-walk-south.png', 152]] as const) {
    const bytes = await readFile(new URL(file, root));
    assert.equal(bytes.readUInt32BE(16), 736, file);
    assert.equal(bytes.readUInt32BE(20), height, file);
  }
});


test('cavalry east uses four walk frames for both teams, freezes by distance, and returns to attack', () => {
  const standing = {} as CanvasImageSource, walking = {} as CanvasImageSource;
  const art: Art = { newRecruits: { troop5: standing }, newRecruitWalks: { troop5East: walking } };
  for (const team of ['ally', 'enemy'] as const) {
    const roster = new BattleRoster({ ...BATTLE_FORMATION, soldiers: [] }, () => .5);
    const unit = roster.spawnRecruit({ troop: 'cavalry', team, x: 360, y: 800 }, 0, undefined, { elite: false });
    assert.equal(unit.recruitKind, 'troop5');
    Object.assign(unit, { mode: 'chasing', aimX: 1, aimY: 0, walkDistance: 0 });
    for (let col = 0; col < 4; col++) {
      unit.walkDistance = col * 8;
      const frame = newRecruitFrame(art, unit, 2)!;
      assert.equal(frame.image, walking); assert.equal(frame.sourceX, col * 184);
      assert.deepEqual(frame.cell, { w: 184, h: 152, footX: 92, footY: 126 });
      assert.deepEqual(newRecruitFrame(art, unit, 3), frame);
    }
    unit.aimX = 0; unit.aimY = 1; assert.equal(newRecruitFrame(art, unit, 2)!.image, standing);
    unit.aimX = 1; unit.aimY = 0; unit.mode = 'windup'; unit.swingAt = 3;
    assert.equal(newRecruitFrame(art, unit, 2.9)!.image, standing);
  }
});


test('cavalry northeast selects its own four-frame walk for both teams and falls back for attacks and missing directions', () => {
  const standing = {} as CanvasImageSource, walking = {} as CanvasImageSource;
  const art: Art = { newRecruits: { troop5: standing }, newRecruitWalks: { troop5NorthEast: walking } };
  for (const team of ['ally', 'enemy'] as const) {
    const roster = new BattleRoster({ ...BATTLE_FORMATION, soldiers: [] }, () => .5);
    const unit = roster.spawnRecruit({ troop: 'cavalry', team, x: 360, y: 800 }, 0, undefined, { elite: false });
    assert.equal(unit.recruitKind, 'troop5');
    Object.assign(unit, { mode: 'chasing', aimX: 1, aimY: -1, walkDistance: 0 });
    for (let col = 0; col < 4; col++) {
      unit.walkDistance = col * 8;
      const frame = newRecruitFrame(art, unit, 2)!;
      assert.equal(frame.image, walking); assert.equal(frame.sourceX, col * 184);
      assert.deepEqual(frame.cell, { w: 184, h: 152, footX: 92, footY: 126 });
      assert.deepEqual(newRecruitFrame(art, unit, 3), frame);
    }
    unit.aimX = 0; unit.aimY = -1; assert.equal(newRecruitFrame(art, unit, 2)!.image, standing);
    unit.aimX = 1; unit.aimY = -1; unit.mode = 'windup'; unit.swingAt = 3;
    assert.equal(newRecruitFrame(art, unit, 2.9)!.image, standing);
  }
});


test('cavalry north uses four walk frames for both teams and falls back for attacks and missing directions', () => {
  const standing = {} as CanvasImageSource, walking = {} as CanvasImageSource;
  const art: Art = { newRecruits: { troop5: standing }, newRecruitWalks: { troop5North: walking } };
  for (const team of ['ally', 'enemy'] as const) {
    const roster = new BattleRoster({ ...BATTLE_FORMATION, soldiers: [] }, () => .5);
    const unit = roster.spawnRecruit({ troop: 'cavalry', team, x: 360, y: 800 }, 0, undefined, { elite: false });
    assert.equal(unit.recruitKind, 'troop5');
    Object.assign(unit, { mode: 'chasing', aimX: 0, aimY: -1, walkDistance: 0 });
    for (let col = 0; col < 4; col++) {
      unit.walkDistance = col * 8;
      const frame = newRecruitFrame(art, unit, 2)!;
      assert.equal(frame.image, walking); assert.equal(frame.sourceX, col * 184);
      assert.deepEqual(frame.cell, { w: 184, h: 152, footX: 92, footY: 126 });
      assert.deepEqual(newRecruitFrame(art, unit, 3), frame);
    }
    unit.aimX = -1; unit.aimY = 0; assert.equal(newRecruitFrame(art, unit, 2)!.image, standing);
    unit.aimX = 0; unit.aimY = -1; unit.mode = 'windup'; unit.swingAt = 3;
    assert.equal(newRecruitFrame(art, unit, 2.9)!.image, standing);
  }
});


test('cavalry unloaded walk assets fall back to their own standing direction', () => {
  const standing = {} as CanvasImageSource;
  const art: Art = { newRecruits: { troop5: standing } };
  for (const team of ['ally', 'enemy'] as const) {
    const roster = new BattleRoster({ ...BATTLE_FORMATION, soldiers: [] }, () => .5);
    const unit = roster.spawnRecruit({ troop: 'cavalry', team, x: 360, y: 800 }, 0, undefined, { elite: false });
    for (const [aimX, aimY, row] of [[0, 1, 4]] as const) {
      Object.assign(unit, { mode: 'chasing', aimX, aimY, walkDistance: 16 });
      const frame = newRecruitFrame(art, unit, 2)!;
      assert.equal(frame.image, standing);
      assert.equal(frame.sourceX, 0);
      assert.equal(frame.sourceY, row * 152);
    }
  }
});


test('cavalry southeast walks through four distance-based frames for both teams and falls back to attack', () => {
  const standing = {} as CanvasImageSource, walking = {} as CanvasImageSource;
  const art: Art = { newRecruits: { troop5: standing }, newRecruitWalks: { troop5SouthEast: walking } };
  for (const team of ['ally', 'enemy'] as const) {
    const roster = new BattleRoster({ ...BATTLE_FORMATION, soldiers: [] }, () => .5);
    const unit = roster.spawnRecruit({ troop: 'cavalry', team, x: 360, y: 800 }, 0, undefined, { elite: false });
    Object.assign(unit, { mode: 'chasing', aimX: 1, aimY: 1, walkDistance: 0 });
    for (let col = 0; col < 4; col++) {
      unit.walkDistance = col * 8;
      const frame = newRecruitFrame(art, unit, 2)!;
      assert.equal(frame.image, walking);
      assert.equal(frame.sourceX, col * 184);
      assert.deepEqual(frame.cell, { w: 184, h: 152, footX: 92, footY: 126 });
      assert.deepEqual(newRecruitFrame(art, unit, 3), frame);
    }
    unit.mode = 'windup'; unit.swingAt = 3;
    assert.equal(newRecruitFrame(art, unit, 2.9)!.image, standing);
  }
});


test('cavalry west uses four distance-driven walk frames for both teams and returns to attack', () => {
  const standing = {} as CanvasImageSource, walking = {} as CanvasImageSource;
  const art: Art = { newRecruits: { troop5: standing }, newRecruitWalks: { troop5West: walking } };
  for (const team of ['ally', 'enemy'] as const) {
    const roster = new BattleRoster({ ...BATTLE_FORMATION, soldiers: [] }, () => .5);
    const unit = roster.spawnRecruit({ troop: 'cavalry', team, x: 360, y: 800 }, 0, undefined, { elite: false });
    Object.assign(unit, { mode: 'chasing', aimX: -1, aimY: 0, walkDistance: 0 });
    for (let col = 0; col < 4; col++) {
      unit.walkDistance = col * 8;
      const frame = newRecruitFrame(art, unit, 2)!;
      assert.equal(frame.image, walking);
      assert.equal(frame.sourceX, col * 184);
      assert.deepEqual(frame.cell, { w: 184, h: 152, footX: 92, footY: 126 });
      assert.deepEqual(newRecruitFrame(art, unit, 3), frame);
    }
    unit.mode = 'windup'; unit.swingAt = 3;
    assert.equal(newRecruitFrame(art, unit, 2.9)!.image, standing);
  }
});


test('cavalry southwest uses four distance-driven walk frames for both teams and returns to attack', () => {
  const standing = {} as CanvasImageSource, walking = {} as CanvasImageSource;
  const art: Art = { newRecruits: { troop5: standing }, newRecruitWalks: { troop5SouthWest: walking } };
  for (const team of ['ally', 'enemy'] as const) {
    const roster = new BattleRoster({ ...BATTLE_FORMATION, soldiers: [] }, () => .5);
    const unit = roster.spawnRecruit({ troop: 'cavalry', team, x: 360, y: 800 }, 0, undefined, { elite: false });
    Object.assign(unit, { mode: 'chasing', aimX: -1, aimY: 1, walkDistance: 0 });
    for (let col = 0; col < 4; col++) {
      unit.walkDistance = col * 8;
      const frame = newRecruitFrame(art, unit, 2)!;
      assert.equal(frame.image, walking);
      assert.equal(frame.sourceX, col * 184);
      assert.deepEqual(frame.cell, { w: 184, h: 152, footX: 92, footY: 126 });
      assert.deepEqual(newRecruitFrame(art, unit, 3), frame);
    }
    unit.mode = 'windup'; unit.swingAt = 3;
    assert.equal(newRecruitFrame(art, unit, 2.9)!.image, standing);
  }
});


test('cavalry northwest uses four distance-driven walk frames for both teams and returns to attack', () => {
  const standing = {} as CanvasImageSource, walking = {} as CanvasImageSource;
  const art: Art = { newRecruits: { troop5: standing }, newRecruitWalks: { troop5NorthWest: walking } };
  for (const team of ['ally', 'enemy'] as const) {
    const roster = new BattleRoster({ ...BATTLE_FORMATION, soldiers: [] }, () => .5);
    const unit = roster.spawnRecruit({ troop: 'cavalry', team, x: 360, y: 800 }, 0, undefined, { elite: false });
    Object.assign(unit, { mode: 'chasing', aimX: -1, aimY: -1, walkDistance: 0 });
    for (let col = 0; col < 4; col++) {
      unit.walkDistance = col * 8;
      const frame = newRecruitFrame(art, unit, 2)!;
      assert.equal(frame.image, walking);
      assert.equal(frame.sourceX, col * 184);
      assert.deepEqual(frame.cell, { w: 184, h: 152, footX: 92, footY: 126 });
      assert.deepEqual(newRecruitFrame(art, unit, 3), frame);
    }
    unit.mode = 'windup'; unit.swingAt = 3;
    assert.equal(newRecruitFrame(art, unit, 2.9)!.image, standing);
  }
});


test('cavalry south uses its own four distance-driven walk frames for both teams and returns to attack', () => {
  const standing = {} as CanvasImageSource, walking = {} as CanvasImageSource;
  const art: Art = { newRecruits: { troop5: standing }, newRecruitWalks: { troop5South: walking } };
  for (const team of ['ally', 'enemy'] as const) {
    const roster = new BattleRoster({ ...BATTLE_FORMATION, soldiers: [] }, () => .5);
    const unit = roster.spawnRecruit({ troop: 'cavalry', team, x: 360, y: 800 }, 0, undefined, { elite: false });
    Object.assign(unit, { mode: 'chasing', aimX: 0, aimY: 1, walkDistance: 0 });
    for (let col = 0; col < 4; col++) {
      unit.walkDistance = col * 8;
      const frame = newRecruitFrame(art, unit, 2)!;
      assert.equal(frame.image, walking);
      assert.equal(frame.sourceX, col * 184);
      assert.deepEqual(frame.cell, { w: 184, h: 152, footX: 92, footY: 126 });
      assert.deepEqual(newRecruitFrame(art, unit, 3), frame);
    }
    unit.mode = 'windup'; unit.swingAt = 3;
    assert.equal(newRecruitFrame(art, unit, 2.9)!.image, standing);
  }
});


test('repaired crossbow east uses its four distance-driven walk frames for both teams and returns to attack', () => {
  const standing = {} as CanvasImageSource, walking = {} as CanvasImageSource;
  const art: Art = { newRecruits: { troop4: standing }, newRecruitWalks: { troop4East: walking } };
  for (const team of ['ally', 'enemy'] as const) {
    const roster = new BattleRoster({ ...BATTLE_FORMATION, soldiers: [] }, () => .5);
    roster.spawnRecruit({ troop: 'archer', team, x: 360, y: 800 }, 0, undefined, { elite: false });
    const unit = roster.spawnRecruit({ troop: 'archer', team, x: 360, y: 800 }, 0, undefined, { elite: false });
    assert.equal(unit.recruitKind, 'troop4');
    Object.assign(unit, { mode: 'chasing', aimX: 1, aimY: 0, walkDistance: 0 });
    for (let col = 0; col < 4; col++) {
      unit.walkDistance = col * 8;
      const frame = newRecruitFrame(art, unit, 2)!;
      assert.equal(frame.image, walking);
      assert.equal(frame.sourceX, col * 184);
      assert.deepEqual(frame.cell, { w: 184, h: 152, footX: 92, footY: 126 });
      assert.deepEqual(newRecruitFrame(art, unit, 3), frame);
    }
    unit.mode = 'windup'; unit.swingAt = 3;
    assert.equal(newRecruitFrame(art, unit, 2.9)!.image, standing);
  }
});


test('shield-sword elite north selects four distance-based walk frames and falls back to attacks and other directions', () => {
  const standing = {} as CanvasImageSource, walking = {} as CanvasImageSource;
  const art: Art = { newRecruits: { elite1: standing }, newRecruitWalks: { elite1North: walking } };
  const roster = new BattleRoster({ ...createPlayerCombatSetup([]), allowEnemyEliteRecruits: true }, () => .5);
  const unit = roster.spawnRecruit({ troop: 'archer', team: 'enemy', x: 360, y: 800 }, 0, undefined, { elite: true });
  assert.equal(unit.recruitKind, 'elite1');
  Object.assign(unit, { mode: 'chasing', aimX: 0, aimY: -1, walkDistance: 0 });
  for (let col = 0; col < 4; col++) {
    unit.walkDistance = col * 8;
    const frame = newRecruitFrame(art, unit, 2)!;
    assert.equal(frame.image, walking);
    assert.equal(frame.sourceX, col * 184);
    assert.deepEqual(frame.cell, { w: 184, h: 152, footX: 92, footY: 126 });
    assert.deepEqual(newRecruitFrame(art, unit, 3), frame);
  }
  unit.aimY = 1; assert.equal(newRecruitFrame(art, unit, 2)!.image, standing);
  unit.aimY = -1; unit.mode = 'windup'; unit.swingAt = 3;
  assert.equal(newRecruitFrame(art, unit, 2.9)!.image, standing);
});


test('shield-spear elite east selects four distance-based walk frames and falls back to attacks and unregistered directions', () => {
  const standing = {} as CanvasImageSource, walking = {} as CanvasImageSource;
  const art: Art = { newRecruits: { elite2: standing }, newRecruitWalks: { elite2East: walking } };
  const roster = new BattleRoster({ ...createPlayerCombatSetup([]), allowEnemyEliteRecruits: true }, () => .5);
  const unit = roster.spawnRecruit({ troop: 'lancer', team: 'enemy', x: 360, y: 800 }, 0, undefined, { elite: true });
  assert.equal(unit.recruitKind, 'elite2');
  Object.assign(unit, { mode: 'chasing', aimX: 1, aimY: 0, walkDistance: 0 });
  for (let col = 0; col < 4; col++) {
    unit.walkDistance = col * 8;
    const frame = newRecruitFrame(art, unit, 2)!;
    assert.equal(frame.image, walking);
    assert.equal(frame.sourceX, col * 184);
    assert.deepEqual(frame.cell, { w: 184, h: 152, footX: 92, footY: 126 });
    assert.deepEqual(newRecruitFrame(art, unit, 3), frame);
  }
  unit.aimX = -1; assert.equal(newRecruitFrame(art, unit, 2)!.image, standing);
  unit.aimX = 1; unit.mode = 'windup'; unit.swingAt = 3;
  assert.equal(newRecruitFrame(art, unit, 2.9)!.image, standing);
});


test('shield-sword elite south selects four distance-based walk frames and falls back to attacks', () => {
  const standing = {} as CanvasImageSource, walking = {} as CanvasImageSource;
  const art: Art = { newRecruits: { elite1: standing }, newRecruitWalks: { elite1South: walking } };
  const roster = new BattleRoster({ ...createPlayerCombatSetup([]), allowEnemyEliteRecruits: true }, () => .5);
  const unit = roster.spawnRecruit({ troop: 'archer', team: 'enemy', x: 360, y: 800 }, 0, undefined, { elite: true });
  assert.equal(unit.recruitKind, 'elite1');
  Object.assign(unit, { mode: 'chasing', aimX: 0, aimY: 1, walkDistance: 0 });
  for (let col = 0; col < 4; col++) {
    unit.walkDistance = col * 8;
    const frame = newRecruitFrame(art, unit, 2)!;
    assert.equal(frame.image, walking);
    assert.equal(frame.sourceX, col * 184);
    assert.deepEqual(frame.cell, { w: 184, h: 152, footX: 92, footY: 126 });
    assert.deepEqual(newRecruitFrame(art, unit, 3), frame);
  }
  unit.mode = 'windup'; unit.swingAt = 3;
  assert.equal(newRecruitFrame(art, unit, 2.9)!.image, standing);
});


test('shield-sword elite east selects distance-based walk frames and falls back to attacks', () => {
  const standing = {} as CanvasImageSource, walking = {} as CanvasImageSource;
  const art: Art = { newRecruits: { elite1: standing }, newRecruitWalks: { elite1East: walking } };
  const roster = new BattleRoster({ ...createPlayerCombatSetup([]), allowEnemyEliteRecruits: true }, () => .5);
  const unit = roster.spawnRecruit({ troop: 'archer', team: 'enemy', x: 360, y: 800 }, 0, undefined, { elite: true });
  assert.equal(unit.recruitKind, 'elite1');
  Object.assign(unit, { mode: 'chasing', aimX: 1, aimY: 0, walkDistance: 0 });
  for (let col = 0; col < 4; col++) {
    unit.walkDistance = col * 8;
    const frame = newRecruitFrame(art, unit, 2)!;
    assert.equal(frame.image, walking);
    assert.equal(frame.sourceX, col * 184);
    assert.deepEqual(frame.cell, { w: 184, h: 152, footX: 92, footY: 126 });
    assert.deepEqual(newRecruitFrame(art, unit, 3), frame);
  }
  unit.mode = 'windup'; unit.swingAt = 3;
  assert.equal(newRecruitFrame(art, unit, 2.9)!.image, standing);
});


test('shield-sword elite diagonal walks use the matching frames and return to attack', () => {
  const standing = {} as CanvasImageSource, northeast = {} as CanvasImageSource, southeast = {} as CanvasImageSource;
  const art: Art = { newRecruits: { elite1: standing }, newRecruitWalks: { elite1NorthEast: northeast, elite1SouthEast: southeast } };
  for (const [aimY, walking] of [[-1, northeast], [1, southeast]] as const) {
    const roster = new BattleRoster({ ...createPlayerCombatSetup([]), allowEnemyEliteRecruits: true }, () => .5);
    const unit = roster.spawnRecruit({ troop: 'archer', team: 'enemy', x: 360, y: 800 }, 0, undefined, { elite: true });
    assert.equal(unit.recruitKind, 'elite1');
    Object.assign(unit, { mode: 'chasing', aimX: 1, aimY, walkDistance: 0 });
    for (let col = 0; col < 4; col++) {
      unit.walkDistance = col * 8;
      const frame = newRecruitFrame(art, unit, 2)!;
      assert.equal(frame.image, walking);
      assert.equal(frame.sourceX, col * 184);
      assert.deepEqual(frame.cell, { w: 184, h: 152, footX: 92, footY: 126 });
      assert.deepEqual(newRecruitFrame(art, unit, 3), frame);
    }
    unit.mode = 'windup'; unit.swingAt = 3;
    assert.equal(newRecruitFrame(art, unit, 2.9)!.image, standing);
  }
});


test('shield-sword elite west selects its walk frames and returns to attack', () => {
  const standing = {} as CanvasImageSource, walking = {} as CanvasImageSource;
  const art: Art = { newRecruits: { elite1: standing }, newRecruitWalks: { elite1West: walking } };
  const roster = new BattleRoster({ ...createPlayerCombatSetup([]), allowEnemyEliteRecruits: true }, () => .5);
  const unit = roster.spawnRecruit({ troop: 'archer', team: 'enemy', x: 360, y: 800 }, 0, undefined, { elite: true });
  assert.equal(unit.recruitKind, 'elite1');
  Object.assign(unit, { mode: 'chasing', aimX: -1, aimY: 0, walkDistance: 0 });
  for (let col = 0; col < 4; col++) {
    unit.walkDistance = col * 8;
    const frame = newRecruitFrame(art, unit, 2)!;
    assert.equal(frame.image, walking);
    assert.equal(frame.sourceX, col * 184);
    assert.deepEqual(frame.cell, { w: 184, h: 152, footX: 92, footY: 126 });
    assert.deepEqual(newRecruitFrame(art, unit, 3), frame);
  }
  unit.mode = 'windup'; unit.swingAt = 3;
  assert.equal(newRecruitFrame(art, unit, 2.9)!.image, standing);
});


test('shield-sword elite left diagonals select matching distance-driven walk frames and return to attack', () => {
  const standing = {} as CanvasImageSource, southwest = {} as CanvasImageSource, northwest = {} as CanvasImageSource;
  const art: Art = { newRecruits: { elite1: standing }, newRecruitWalks: { elite1SouthWest: southwest, elite1NorthWest: northwest } };
  for (const [aimY, walking] of [[1, southwest], [-1, northwest]] as const) {
    const roster = new BattleRoster({ ...createPlayerCombatSetup([]), allowEnemyEliteRecruits: true }, () => .5);
    const unit = roster.spawnRecruit({ troop: 'archer', team: 'enemy', x: 360, y: 800 }, 0, undefined, { elite: true });
    assert.equal(unit.recruitKind, 'elite1');
    Object.assign(unit, { mode: 'chasing', aimX: -1, aimY, walkDistance: 0 });
    for (let col = 0; col < 4; col++) {
      unit.walkDistance = col * 8;
      const frame = newRecruitFrame(art, unit, 2)!;
      assert.equal(frame.image, walking);
      assert.equal(frame.sourceX, col * 184);
      assert.deepEqual(frame.cell, { w: 184, h: 152, footX: 92, footY: 126 });
      assert.deepEqual(newRecruitFrame(art, unit, 3), frame);
    }
    unit.mode = 'windup'; unit.swingAt = 3;
    assert.equal(newRecruitFrame(art, unit, 2.9)!.image, standing);
  }
});

test('shield-spear elite new direction strips cycle by distance and return to attack', async () => {
  const standing = {} as CanvasImageSource;
  const markers = { elite2NorthEast: {} as CanvasImageSource, elite2SouthEast: {} as CanvasImageSource, elite2SouthWest: {} as CanvasImageSource, elite2West: {} as CanvasImageSource, elite2NorthWest: {} as CanvasImageSource };
  const art: Art = { newRecruits: { elite2: standing }, newRecruitWalks: markers };
  const cases = [
    [1, -1, markers.elite2NorthEast, 'north-east'], [1, 1, markers.elite2SouthEast, 'south-east'],
    [-1, 1, markers.elite2SouthWest, 'south-west'], [-1, 0, markers.elite2West, 'west'],
    [-1, -1, markers.elite2NorthWest, 'north-west'],
  ] as const;
  for (const [aimX, aimY, walking, direction] of cases) {
    const roster = new BattleRoster({ ...createPlayerCombatSetup([]), allowEnemyEliteRecruits: true }, () => .5);
    const unit = roster.spawnRecruit({ troop: 'lancer', team: 'enemy', x: 360, y: 800 }, 0, undefined, { elite: true });
    assert.equal(unit.recruitKind, 'elite2');
    Object.assign(unit, { mode: 'chasing', aimX, aimY, walkDistance: 0 });
    for (let col = 0; col < 4; col++) {
      unit.walkDistance = col * 8;
      const frame = newRecruitFrame(art, unit, 2)!;
      assert.equal(frame.image, walking); assert.equal(frame.sourceX, col * 184);
      assert.deepEqual(frame.cell, { w: 184, h: 152, footX: 92, footY: 126 });
      assert.deepEqual(newRecruitFrame(art, unit, 3), frame);
    }
    unit.mode = 'windup'; unit.swingAt = 3;
    assert.equal(newRecruitFrame(art, unit, 2.9)!.image, standing);
    const bytes = await readFile(new URL(`elite2-walk-${direction}.png`, root));
    assert.equal(bytes.readUInt32BE(16), 736); assert.equal(bytes.readUInt32BE(20), 152);
  }
});

test('repaired crossbow directions select their own distance-based frames for both teams', async () => {
  const standing = {} as CanvasImageSource;
  const markers = { troop4NorthEast: {} as CanvasImageSource, troop4SouthEast: {} as CanvasImageSource, troop4South: {} as CanvasImageSource, troop4SouthWest: {} as CanvasImageSource, troop4West: {} as CanvasImageSource, troop4NorthWest: {} as CanvasImageSource };
  const art: Art = { newRecruits: { troop4: standing }, newRecruitWalks: markers };
  const cases = [[1,-1,markers.troop4NorthEast,'north-east'],[1,1,markers.troop4SouthEast,'south-east'],[0,1,markers.troop4South,'south-single'],[-1,1,markers.troop4SouthWest,'south-west'],[-1,0,markers.troop4West,'west'],[-1,-1,markers.troop4NorthWest,'north-west']] as const;
  for (const team of ['ally', 'enemy'] as const) {
    for (const [aimX, aimY, walking, direction] of cases) {
      const roster = new BattleRoster({ ...BATTLE_FORMATION, soldiers: [] }, () => .5);
      roster.spawnRecruit({ troop: 'archer', team, x: 360, y: 800 }, 0, undefined, { elite: false });
      const unit = roster.spawnRecruit({ troop: 'archer', team, x: 360, y: 800 }, 0, undefined, { elite: false });
      assert.equal(unit.recruitKind, 'troop4');
      Object.assign(unit, { mode: 'chasing', aimX, aimY, walkDistance: 0 });
      for (let col = 0; col < 4; col++) {
        unit.walkDistance = col * 8;
        const frame = newRecruitFrame(art, unit, 2)!;
        assert.equal(frame.image, walking); assert.equal(frame.sourceX, col * 184);
        assert.deepEqual(frame.cell, { w: 184, h: 152, footX: 92, footY: 126 });
        assert.deepEqual(newRecruitFrame(art, unit, 3), frame);
      }
      unit.mode = 'windup'; unit.swingAt = 3;
      const attack = newRecruitFrame(art, unit, 2.9)!;
      assert.equal(attack.image, standing);
      if (direction === 'south-west') assert.equal(attack.sourceY, 5 * 152, 'attack uses the repaired southwest row');
      const bytes = await readFile(new URL(direction === 'south-single' ? 'troop4-walk-south-repair-single-20261221.png' : `troop4-walk-${direction}-repair-20261221.png`, root));
      assert.equal(bytes.readUInt32BE(16), 736); assert.equal(bytes.readUInt32BE(20), 152);
    }
  }
});
