import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import test from 'node:test';
import { loadBattleArt, loadBattleCoreArt } from '../src/battle/art.ts';
import { NEW_RECRUIT_SOURCES, NEW_RECRUIT_WALK_SOURCES } from '../src/battle/new-recruits.ts';
import { HERO_ATTACK_SOURCES, RUNTIME_RESOURCES } from '../src/resources.ts';

const retired = /^assets\/battle\/(?:troop-motion|troop-attacks|elite-enemy)\/|^assets\/battle\/hero-(?:cao-cao|diao-chan|guan-yu|liu-bei|lu-bu|sima-yi|zhang-fei|zhou-yu|zhuge-liang)\.png$/;
const image = {} as CanvasImageSource;

test('retired soldier and hero portrait resources are neither packaged nor present', () => {
  assert.deepEqual(RUNTIME_RESOURCES.filter(({path}) => retired.test(path)), []);
  for (const hero of ['cao-cao','diao-chan','guan-yu','liu-bei','lu-bu','sima-yi','zhang-fei','zhou-yu','zhuge-liang'])
    assert.equal(existsSync(`assets/battle/hero-${hero}.png`), false, hero);
  for (const team of ['ally','enemy']) for (const role of ['archer','cavalry','guard','lancer']) {
    assert.equal(existsSync(`assets/battle/troop-motion/${team}-${role}.png`), false);
    assert.equal(existsSync(`assets/battle/troop-attacks/${team}-${role}.png`), false);
  }
  assert.equal(existsSync('assets/battle/troop-attacks/manifest.json'), false);
});

test('progressive and complete loaders only request current artwork and expose it before play', async () => {
  for (const load of [loadBattleCoreArt, loadBattleArt]) {
    const requested: string[] = [];
    const art = await load(async path => { requested.push(path); assert.ok(!retired.test(path), path); assert.ok(existsSync(path), path); return image; });
    for (const [kind] of NEW_RECRUIT_SOURCES) assert.ok(art.newRecruits?.[kind], kind);
    for (const [kind] of NEW_RECRUIT_WALK_SOURCES) assert.ok(art.newRecruitWalks?.[kind], kind);
    for (const [hero] of HERO_ATTACK_SOURCES) assert.ok(art.heroAttacks?.[hero], hero);
  }
});
