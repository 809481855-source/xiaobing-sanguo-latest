import assert from 'node:assert/strict';
import test from 'node:test';
import { preloadRuntime, preloadWebAudio } from '../src/platform/startup-preload.ts';
import { RUNTIME_RESOURCES } from '../src/resources.ts';

test('web battle preparation does not wait for slow or unavailable audio', async () => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const requested: string[] = [];
  const sounds = preloadWebAudio(async path => { requested.push(path); await gate; });
  let audioFromBattle = 0;
  await preloadRuntime(async () => ({} as CanvasImageSource), async () => { audioFromBattle++; await gate; }, () => {}, { excludeAudio: true });
  assert.equal(audioFromBattle, 0);
  assert.equal(requested.length, RUNTIME_RESOURCES.filter(item => item.group === 'audio').length);
  release(); await sounds;
});

test('a failed optional audio download does not prevent the remaining sounds from preparing', async () => {
  const calls: string[] = [];
  await preloadWebAudio(async path => { calls.push(path); if (calls.length === 1) throw Error('offline'); });
  assert.equal(calls.length, RUNTIME_RESOURCES.filter(item => item.group === 'audio').length + 1);
  assert.equal(calls.filter(path => path === calls[0]).length, 2);
});
