import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { soldierPreviewConfig } from '../tools/soldier-preview.mjs';
import { ATTACK_DIRECTIONS } from '../src/battle/directional-actor.ts';
import { NEW_RECRUITS, NEW_RECRUIT_WALK_SOURCES, WALK_BY_DIRECTION } from '../src/battle/new-recruits.ts';

test('soldier review derives all troop images and registered walks from the game', async () => {
  const config = soldierPreviewConfig();
  assert.deepEqual(config.directions, ATTACK_DIRECTIONS);
  assert.deepEqual(Object.keys(config.units), Object.keys(NEW_RECRUITS));
  const paths = Object.fromEntries(NEW_RECRUIT_WALK_SOURCES);
  for (const [kind, unit] of Object.entries(config.units)) {
    assert.deepEqual(unit.cell, NEW_RECRUITS[kind].cell);
    assert.deepEqual(unit.foot, NEW_RECRUITS[kind].foot);
    assert.ok((await readFile(unit.image)).length > 0, `${kind} attack image exists`);
    const registered = WALK_BY_DIRECTION[kind] ?? {};
    assert.deepEqual(Object.keys(unit.walks), Object.keys(registered));
    for (const [direction, key] of Object.entries(registered)) {
      assert.equal(unit.walks[direction], paths[key]);
      assert.ok((await readFile(unit.walks[direction])).length > 0, `${kind}/${direction} walk exists`);
    }
  }
  assert.equal(config.units.troop2.airborne, true);
  assert.deepEqual(config.units.troop2.walks, {});
});
