import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DEMON_LUBU_ART, DEMON_LUBU_DRAFT_GRIDS } from '../src/story/demon-lubu-assets.ts';
import { RUNTIME_RESOURCES } from '../src/resources.ts';

test('demon Lu Bu draft sheets are packaged as actual WebP story resources', () => {
  for (const path of Object.values(DEMON_LUBU_ART)) {
    const image = readFileSync(path);
    assert.equal(image.toString('ascii', 0, 4), 'RIFF');
    assert.equal(image.toString('ascii', 8, 12), 'WEBP');
    assert.ok(RUNTIME_RESOURCES.some(resource => resource.path === path && resource.group === 'story' && resource.mime === 'image/webp'));
  }
});

test('draft metadata states actual available poses and does not invent missing summon frames', () => {
  assert.equal(DEMON_LUBU_DRAFT_GRIDS.slam.frames, 4);
  assert.equal(DEMON_LUBU_DRAFT_GRIDS.roarA.frames + DEMON_LUBU_DRAFT_GRIDS.roarB.frames, 32);
  assert.equal(DEMON_LUBU_DRAFT_GRIDS.summonA.frames, 16);
});
