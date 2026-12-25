import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { drawLiveHeroWave, drawHeroSkillCue } from '../src/battle/hero-skill-fx.ts';
import { heroSkillFlightLoops as atlas } from '../src/battle/hero-skill-sequence.ts';
import { runtimeAtlas } from '../src/battle/trimmed-atlas.ts';
import { hitY } from '../src/battle/combat/damage.ts';
import { heroCueLife } from '../src/battle/combat/hero-projectile.ts';
import { HERO_SKILLS } from '../src/battle/combat/hero-skill-rules.ts';
import { CombatSimulation } from '../src/battle/combat/simulation.ts';
import type { HeroSkillCue, Projectile, SoldierSpawn } from '../src/battle/combat/model.ts';
import { HERO_SKILL_IMAGES, RUNTIME_RESOURCES } from '../src/resources.ts';
import { wechatAssetPath } from '../src/platform/wechat-package.ts';
import { BATTLE_FORMATION } from './fixtures/battle.ts';

const sheet = {} as CanvasImageSource;
const art = { flightLoops: sheet };
const styles = Object.keys(atlas.styles) as (keyof typeof atlas.styles)[];
const TAU = Math.PI * 2;

function record() {
  const images: number[][] = [], turns: number[] = [], positions: number[][] = [];
  const ctx = new Proxy({
    drawImage(source: CanvasImageSource, ...coords: number[]) { assert.equal(source, sheet); images.push(coords); },
    translate(x: number, y: number) { positions.push([x, y]); },
    rotate(angle: number) { turns.push(angle); },
  }, { get: (o, k) => Reflect.get(o, k) ?? (() => {}) }) as unknown as CanvasRenderingContext2D;
  return { ctx, images, turns, positions };
}

function projectile(style: keyof typeof atlas.styles, travel = 0, bearing = .6): Projectile {
  const dirX = Math.cos(bearing), dirY = Math.sin(bearing);
  return { x: 260 + travel * dirX, y: 820 + travel * dirY, dirX, dirY, kind: 'wave', team: 'ally',
    damage: 100, speed: HERO_SKILLS[style].speed, style, targetId: 'target', traveled: travel,
    heroWave: { style, origin: { x: 260, y: 820 }, limit: 675, canHitCart: false, variant: 'main', hits: new Set() } };
}

test('seven reviewed Studio flight loops bundle separately from wind and the instant beam', async () => {
  assert.deepEqual([...styles].sort(), ['flame', 'halberd', 'iron', 'jade', 'petal', 'shadow', 'twin']);
  const source = `assets/battle/vfx/${atlas.file}`;
  const pack = runtimeAtlas(source);
  assert.ok(RUNTIME_RESOURCES.some(resource => resource.path === pack && resource.group === 'hero-skills'));
  assert.deepEqual(HERO_SKILL_IMAGES.find(entry => entry[0] === 'flightLoops'), ['flightLoops', pack]);
  assert.ok(wechatAssetPath(pack).startsWith('battle-assets/'));
  const bytes = await readFile(new URL('../' + source, import.meta.url));
  assert.equal(bytes.readUInt32BE(16), atlas.cell * atlas.columns);
  assert.equal(bytes[25], 6);
  const rows = new Set<number>();
  for (const key of styles) {
    const clip = atlas.styles[key];
    assert.match(clip.imageJob, /^[a-f0-9]{32}$/);
    assert.ok(clip.phases.flight.sourceFrames.length >= 9);
    for (const phase of Object.values(clip.phases)) {
      assert.ok(phase.visible.every(axis => axis > 0 && axis < 1));
      const end = phase.row + Math.ceil(phase.frames / atlas.columns);
      for (let row = phase.row; row < end; row++) { assert.ok(!rows.has(row)); rows.add(row); }
    }
  }
  assert.equal(bytes.readUInt32BE(20), rows.size * atlas.cell);
  assert.equal(atlas.styles.shadow.phases.flight.frames, 2 * atlas.styles.shadow.phases.flight.sourceFrames.length);
});

for (const style of styles) test(`${style}: emits a full moving core even with the crowded-field budget`, () => {
  const init = projectile(style, 0);
  const next = projectile(style, 126);
  const low = record(), high = record(), start = record();
  const phase = atlas.styles[style].phases.flight;
  drawLiveHeroWave(start.ctx, init, 1, undefined, true, art);
  drawLiveHeroWave(low.ctx, next, 1, undefined, false, art);
  drawLiveHeroWave(high.ctx, next, 1, undefined, true, art);
  assert.notDeepEqual(start.images[0].slice(0, 4), low.images.at(-1)!.slice(0, 4));
  assert.deepEqual(low.images.at(-1), high.images.at(-1), 'only decorative particles are reduced');
  assert.ok(high.images.length > low.images.length);
  assert.ok(high.images.length <= 15);
  assert.equal(start.images[0][1], phase.row * atlas.cell);
  assert.deepEqual(low.positions.at(-1), [next.x, next.y]);
  const frozen = record();
  drawLiveHeroWave(frozen.ctx, next, 1, undefined, true, art);
  assert.deepEqual(frozen.images, high.images, 'the same combat snapshot stays frozen');
  assert.deepEqual(frozen.turns, high.turns);
  if (['twin', 'iron', 'jade', 'flame'].includes(style)) {
    assert.equal(low.turns.at(-1), start.turns.at(-1), 'directional fronts must not spin');
    const backwards = record();
    drawLiveHeroWave(backwards.ctx, projectile(style, 126, -.7), 1, undefined, true, art);
    assert.ok(Math.abs(backwards.turns.at(-1)! + .7) < 1e-12);
  }
});

for (const [style, period, sign] of [['shadow', .35, -1], ['halberd', .22, 1], ['petal', .48, -1]] as const) {
  test(`${style}: rotates monotonically through an entire revolution`, () => {
    const angles = Array.from({ length: 9 }, (_, i) => {
      const out = record();
      drawLiveHeroWave(out.ctx, projectile(style, i / 8 * period * HERO_SKILLS[style].speed), 1, undefined, false, art);
      return out.turns.at(-1)!;
    });
    assert.ok(Math.abs(angles.at(-1)! - angles[0] - sign * TAU) < 1e-10);
    for (let i = 1; i < angles.length; i++) assert.ok((angles[i] - angles[i - 1]) * sign > 0);
  });
}

test('red child starts at the exact parent spin phase, and splash and branch damage are unchanged', () => {
  const targets: SoldierSpawn[] = [[490, 820], [300, 720], [580, 705], [590, 945]].map(([x,y], i) =>
    ({ id: i === 0 ? 'target' : `other-${i}`, team: 'enemy', x, y, troop: 'guard', maxHp: 1500 }));
  const carts = { ally: { ...BATTLE_FORMATION.carts.ally, cannon: undefined }, enemy: { ...BATTLE_FORMATION.carts.enemy, cannon: undefined } };
  const battle = new CombatSimulation({ soldiers: targets, carts }, () => .5);
  for (const unit of battle.soldiers) { unit.stats = { ...unit.stats, moveSpeed: 0 }; unit.readyAt = Infinity; }
  const parent = projectile('halberd', 0, 0);
  parent.y = hitY(battle.soldiers[0]); parent.heroWave!.origin = { x: parent.x, y: parent.y };
  battle.projectiles.push(parent);
  for (let i = 0; i < 75 && !battle.projectiles.some(use => use.heroWave?.variant === 'split'); i++) battle.step();
  const children = battle.projectiles.filter(p => p.heroWave?.variant === 'split');
  const cue = battle.heroSkillCues.find(cue => cue.kind === 'burst' && cue.style === 'halberd')!;
  assert.equal(children.length, 3);
  assert.equal(new Set(children.map(p => p.targetId)).size, 3);
  assert.ok(children.every(p => p.damage === parent.damage * .5));
  const elapsed = (cue.x - parent.heroWave!.origin.x) / parent.speed;
  assert.ok(elapsed > 0);
  for (const child of children) {
    const out = record();
    assert.deepEqual(child.heroWave!.spin, { age: elapsed, bearing: 0 });
    drawLiveHeroWave(out.ctx, child, 1, undefined, true, art);
    assert.ok(Math.abs(out.turns.at(-1)! - elapsed * TAU / .22) < 1e-12);
  }
});

test('on contact the authored particles continue along the old trace, not a second burst', () => {
  const trail = { speed: HERO_SKILLS.flame.speed, traveled: 165, split: false };
  const cue: HeroSkillCue = { x: 400, y: 700, dirX: 1, dirY: 0, style: 'flame', kind: 'dissolve', core: false, trail, at: 1 };
  const start = record(), after = record(), done = record();
  drawHeroSkillCue(start.ctx, art, cue, 1.03);
  drawHeroSkillCue(after.ctx, art, cue, 1.09);
  assert.ok(start.images.length > 0 && after.images.length > 0);
  assert.deepEqual(start.positions.map(([x]) => x), after.positions.slice(0, start.positions.length).map(([x]) => x));
  assert.ok(start.positions.every(([x]) => x < cue.x));
  drawHeroSkillCue(done.ctx, art, cue, 1 + heroCueLife(cue) + .01);
  assert.equal(done.images.length, 0);
});

test('Zhang Fei changes branches and brightness along fixed endpoints and still has no flying core', () => {
  const beam = { x: 620, y: 750, dirX: -1, dirY: 0, style: 'thunder', kind: 'beam', length: 475, at: 1 } as const;
  const a = record(), b = record(), finish = record();
  for (const [r, time] of [[a, 1], [b, 1.08], [finish, 1.21]] as const) drawHeroSkillCue(r.ctx, { thunder: sheet }, beam, time);
  assert.deepEqual(a.positions, b.positions);
  assert.deepEqual(a.turns, b.turns);
  assert.equal(b.images.length, 2);
  assert.equal(b.images[0][6], b.images[1][6]);
  assert.notDeepEqual(a.images[0].slice(0, 4), b.images[0].slice(0, 4));
  assert.equal(finish.images.length, 0);
});
