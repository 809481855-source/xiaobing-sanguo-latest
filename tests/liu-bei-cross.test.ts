import { runtimeAtlas } from '../src/battle/trimmed-atlas.ts';
import assert from 'node:assert/strict';
import test from 'node:test';
import { drawLiveHeroWave } from '../src/battle/hero-skill-fx.ts';
import { drawSkillBurst } from '../src/battle/skill-impact-fx.ts';
import { HERO_SKILL_IMAGES } from '../src/resources.ts';
import type { Impact, Projectile } from '../src/battle/combat/model.ts';

const cross = {} as CanvasImageSource, oldHit = {} as CanvasImageSource;

test('Liu Bei cross is included in runtime preloading', () => {
  assert.ok(HERO_SKILL_IMAGES.some(([key, path]) => key === 'liuBeiFlight' && path === runtimeAtlas('assets/battle/vfx/liu-bei-cross.png')));
});

for (const team of ['ally','enemy'] as const) for (const [dx,dy] of [[1,0],[1,1],[0,1],[-1,1],[-1,0],[-1,-1],[0,-1],[1,-1]] as const)
  test(`${team} cross is uniformly sized and follows direction ${dx},${dy}`, () => {
    const length = Math.hypot(dx,dy), dirX = dx / length, dirY = dy / length;
    const shot: Projectile = { kind: 'wave', team, x: 300, y: 700, dirX, dirY, targetId: 'target', speed: 985,
      traveled: 30, damage: 20, style: 'twin', heroWave: { style: 'twin', origin: {x:270,y:700}, limit: 500,
        variant: 'main', hits: new Set(), canHitCart: false } };
    const calls: {image: CanvasImageSource; rect: number[]}[] = [], angles: number[] = [];
    const ctx = new Proxy({ drawImage(image: CanvasImageSource, ...rect: number[]) { calls.push({image,rect}); },
      rotate(angle: number) { angles.push(angle); } },
      { get: (target, key) => key in target ? Reflect.get(target, key) : () => {} }) as unknown as CanvasRenderingContext2D;
    drawLiveHeroWave(ctx, shot, 1, undefined, true, { liuBeiFlight: cross });
    assert.equal(calls.length,1); assert.equal(calls[0].image,cross);
    assert.equal(calls[0].rect[6],100); assert.equal(calls[0].rect[7],100);
    assert.ok(Math.abs(angles[0]-Math.atan2(dirY,dirX)) < 1e-9);
  });

test('Liu Bei hit feedback still uses the existing hit atlas', () => {
  const draws: CanvasImageSource[] = [];
  const ctx = new Proxy({ drawImage(image: CanvasImageSource) { draws.push(image); } },
    { get: (target, key) => key in target ? Reflect.get(target, key) : () => {} }) as unknown as CanvasRenderingContext2D;
  const hit: Impact = { x: 300, y: 700, kind: 'wave', target: 'soldier', targetId: 'a', team: 'ally', damage: 20,
    at: 1, style: 'twin', direction: {dirX:1,dirY:0} };
  drawSkillBurst(ctx, hit as Parameters<typeof drawSkillBurst>[1], 1.05, true, { enhanced: oldHit, liuBeiFlight: cross });
  assert.deepEqual(draws,[oldHit]);
});
