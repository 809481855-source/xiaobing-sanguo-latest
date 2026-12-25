import assert from 'node:assert/strict';
import test from 'node:test';
import { BattleGame } from '../src/battle/game.ts';
import { HERO_SKILL_IMAGES, HERO_ULTIMATE_IMAGES, BATTLE_IMAGES, HUD_IMAGES, TROOP_IMAGES } from '../src/resources.ts';

const flush = () => new Promise<void>(resolve => setImmediate(resolve));
const core = new Set([...BATTLE_IMAGES, ...HUD_IMAGES, ...TROOP_IMAGES].map(([, path]) => path));
const delayed = new Set([...HERO_SKILL_IMAGES, ...HERO_ULTIMATE_IMAGES].map(([, path]) => path).filter(path => !core.has(path)));
const image = { width: 720, height: 1600 } as CanvasImageSource;

for (const [mode, random] of [['versus', 0], ['challenge', 0], ['story', 0], ['story', .99]] as const) {
  test(`${mode} ${random} enters battle without waiting for nonessential skill atlases`, async () => {
    const callbacks: ((time: number) => void)[] = [], requests: string[] = [];
    let release!: () => void, phase = '';
    const hold = new Promise<CanvasImageSource>(resolve => { release = () => resolve(image); });
    const ctx = new Proxy({ createLinearGradient: () => ({ addColorStop() {} }), createRadialGradient: () => ({ addColorStop() {} }), measureText: () => ({ width: 24 }) },
      { get: (target, key) => key in target ? Reflect.get(target, key) : () => {} }) as unknown as CanvasRenderingContext2D;
    const game = new BattleGame({ context: ctx, surface: { width: 0, height: 0 }, progressiveArt: true, manualBattleStart: true,
      storyRandom: () => random, requestFrame: cb => callbacks.push(cb), onControls: (_, value) => { phase = value; },
      loadImage: async path => { requests.push(path); return delayed.has(path) ? hold : image; } });
    game.resize({ width: 360, height: 800, dpr: 1 });
    await game.load(); game.act('enter'); game.act(`mode-${mode}`);
    if (mode !== 'story') await game.preloadBattle();
    for (let i = 0; i < 8; i++) await flush();
    if (mode === 'story') {
      for (let t = 0; t < 6000 && phase !== 'ready'; t += 50) { callbacks.shift()?.(t); if (t % 500 === 0) await flush(); }
      await flush();
    }
    assert.equal(phase, 'ready', `${mode} should become playable with optional assets still pending`);
    game.act('start'); assert.equal(phase, 'running');
    assert.ok(requests.some(path => delayed.has(path)), 'enhancements are requested after entry');
    release(); for (let i = 0; i < 5; i++) await flush();
  });
}

test('a failed core image returns to the mode menu and a second attempt can enter', async () => {
  const bad = BATTLE_IMAGES[0][1]; let failures = 0, phase = '';
  const context = new Proxy({ createLinearGradient: () => ({ addColorStop() {} }) },
    { get: (target, key) => key in target ? Reflect.get(target, key) : () => {} }) as unknown as CanvasRenderingContext2D;
  const game = new BattleGame({ context, surface: { width: 0, height: 0 }, progressiveArt: true, manualBattleStart: true,
    requestFrame: () => {}, onControls: (_, value) => { phase = value; },
    loadImage: async path => { if (path === bad && failures++ === 0) throw Error('temporary outage'); return image; } });
  game.resize({ width: 360, height: 800, dpr: 1 }); await game.load(); game.act('enter'); game.act('mode-versus');
  for (let i = 0; i < 12; i++) await flush();
  assert.equal(phase, 'menu');
  assert.equal(game['pendingMode'], undefined);
  assert.match(game['modeStatus']!, /重试/);
  game.act('mode-versus'); await game.preloadBattle(); for (let i = 0; i < 3; i++) await flush();
  assert.equal(phase, 'ready'); game.act('start'); assert.equal(phase, 'running');
});
