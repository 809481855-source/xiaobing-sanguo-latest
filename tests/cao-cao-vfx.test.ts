import { runtimeAtlas } from '../src/battle/trimmed-atlas.ts';
﻿import assert from 'node:assert/strict';
import test from 'node:test';
import { drawLiveHeroWave } from '../src/battle/hero-skill-fx.ts';
import { drawSkillBurst } from '../src/battle/skill-impact-fx.ts';
import { HERO_SKILL_IMAGES } from '../src/resources.ts';
import { CombatSimulation } from '../src/battle/combat/simulation.ts';
import { BATTLE_FORMATION } from './fixtures/battle.ts';
import type { Impact, Projectile } from '../src/battle/combat/model.ts';

const flight = {} as CanvasImageSource, impact = {} as CanvasImageSource, old = {} as CanvasImageSource;
const sprites = { caoFlight: flight, caoImpact: impact, flightLoops: old, enhanced: old, iron: old };
function context(draws: CanvasImageSource[]) {
  return new Proxy({ drawImage(image: CanvasImageSource) { draws.push(image); } },
    { get: (target, key) => key in target ? Reflect.get(target, key) : () => {} }) as unknown as CanvasRenderingContext2D;
}
test('Cao Cao preloads the new Studio flight and round impact textures', () => {
  assert.ok(HERO_SKILL_IMAGES.some(([key, path]) => key === 'caoFlight' && path === runtimeAtlas('assets/battle/vfx/cao-cao-flight.png')));
  assert.ok(HERO_SKILL_IMAGES.some(([key, path]) => key === 'caoImpact' && path === runtimeAtlas('assets/battle/vfx/cao-cao-impact.png')));
});

test('Cao Cao flight and both real impacts prefer the new textures over legacy art', () => {
  const shot: Projectile = { kind: 'wave', team: 'ally', x: 300, y: 700, dirX: 1, dirY: 0, targetId: 'a', speed: 940,
    traveled: 60, damage: 20, style: 'iron', heroWave: { style: 'iron', origin: {x:240,y:700}, limit: 1000,
      variant: 'main', hits: new Set(), canHitCart: false } };
  const draws: CanvasImageSource[] = [];
  drawLiveHeroWave(context(draws), shot, 1, undefined, true, sprites);
  assert.ok(draws.includes(flight));
  for (const targetId of ['a','b']) {
    draws.length = 0;
    const hit: Impact = { x: 300, y: 700, kind: 'wave', target: 'soldier', targetId, team: 'ally', damage: 20, at: 1,
      style: 'iron', direction: { dirX: 1, dirY: 0 } };
    drawSkillBurst(context(draws), hit as Parameters<typeof drawSkillBurst>[1], 1.05, true, sprites);
    assert.deepEqual(draws, [impact]);
  }
});

for (const team of ['ally','enemy'] as const) test(`${team} Cao Cao shot with one target continues beyond the old target-limited range`, () => {
  const other = team === 'ally' ? 'enemy' : 'ally';
  const carts = { ally: { ...BATTLE_FORMATION.carts.ally, cannon: undefined }, enemy: { ...BATTLE_FORMATION.carts.enemy, cannon: undefined } };
  const battle = new CombatSimulation({ carts, soldiers: [
    { id: 'cao', team, troop: 'archer', hero: 'hero-cao-cao', x: 250, y: 800 },
    { id: 'target', team: other, troop: 'guard', x: 400, y: 800, maxHp: 5000 },
  ] }, () => .5);
  const [cao,target] = battle.soldiers;
  target.readyAt = Infinity; target.stats = { ...target.stats, moveSpeed: 0 };
  let shot: Projectile | undefined;
  for (let i=0;i<120 && !shot;i++) { battle.step(); shot = battle.projectiles.find(p=>p.heroWave?.style==='iron'); }
  assert.ok(shot); cao.readyAt = Infinity;
  assert.ok(shot.heroWave!.limit > 2000);
  let hit = false, passedScreen = false;
  for (let i=0;i<220 && battle.projectiles.includes(shot);i++) {
    battle.step();
    hit ||= battle.impacts.some(impact=>impact.targetId==='target');
    passedScreen ||= shot.x > 880;
  }
  assert.ok(hit); assert.ok(passedScreen, 'the same projectile passes beyond the 720px field');
  assert.equal(shot.heroWave!.hits.size, 1);
});
