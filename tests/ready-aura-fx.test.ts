import test from 'node:test';
import assert from 'node:assert/strict';
import { readyFlashAge, readyFlashPose } from '../src/battle/ready-aura-fx.ts';
import { HERO_ULTIMATE_IMAGES } from '../src/battle/resources/hero-ultimates.ts';

test('ready transition flashes once, freezes with battle time and restarts after casting', () => {
  const hero = {};
  assert.equal(readyFlashAge(hero, false, 1), undefined);
  assert.equal(readyFlashAge(hero, true, 2), 0);
  assert.equal(readyFlashAge(hero, true, 2), 0);
  assert.ok(readyFlashAge(hero, true, 2.4)! > .39);
  assert.equal(readyFlashAge(hero, false, 3), undefined);
  assert.equal(readyFlashAge(hero, true, 4), 0);
  assert.equal(readyFlashAge(hero, true, 0), 0); // restarted timeline
  assert.equal(readyFlashAge({}, true, 5), 0); // separate hero
});

test('gold flash precedes bounded sweep and ends', () => {
  assert.equal(readyFlashPose(undefined), undefined);
  assert.equal(readyFlashPose(.09)?.sweep, undefined);
  assert.ok((readyFlashPose(.09)?.opacity ?? 0) > 0);
  assert.ok((readyFlashPose(.3)?.sweep ?? -1) >= 0);
  assert.ok((readyFlashPose(.6)?.sweep ?? 2) <= 1);
  assert.equal(readyFlashPose(.68), undefined);
});

test('rejected rear flame is not registered as an ultimate resource', () => {
  assert.ok(!HERO_ULTIMATE_IMAGES.some(([, path]) => path.includes('ultimate-ready-rear-flame')));
});
