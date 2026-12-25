import assert from 'node:assert/strict';
import { runtimeAtlas } from '../src/battle/trimmed-atlas.ts';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { HERO_SKILL_IMAGES, RUNTIME_RESOURCES } from '../src/resources.ts';
import { drawProjectile } from '../src/battle/attack-fx.ts';
import { COMBAT_STEP } from '../src/battle/combat/config.ts';
import { heroCueLife, resolveHeroWave } from '../src/battle/combat/hero-projectile.ts';
import { heroVisualCastSocket } from '../src/battle/combat/hero-skill-origin.ts';
import { HERO_SKILLS } from '../src/battle/combat/hero-skill-rules.ts';
import type { CombatBoard, Damage, HeroSkillCue, Projectile } from '../src/battle/combat/model.ts';
import { HERO_SKILL_PRESETS } from '../src/battle/combat/skill-presets.ts';
import { CombatSimulation } from '../src/battle/combat/simulation.ts';
import { drawHeroSkillCue } from '../src/battle/hero-skill-fx.ts';
import { heroSkillLifecycle } from '../src/battle/hero-skill-sequence.ts';
import { BATTLE_FORMATION } from './fixtures/battle.ts';

const styles = Object.values(HERO_SKILL_PRESETS).map(preset => preset.active.currentFx);
const carts = {
  ally: { ...BATTLE_FORMATION.carts.ally, cannon: undefined },
  enemy: { ...BATTLE_FORMATION.carts.enemy, cannon: undefined },
};

test('both lifecycle strips have Studio provenance, one RGBA strip per stage and rows for all nine heroes', async () => {
  for (const [stage, row] of Object.entries(heroSkillLifecycle)) {
    assert.deepEqual([...row.rows].sort(), [...styles].sort());
    assert.equal(row.frames, 4);
    assert.match(row.imageJob, /^[a-f0-9]{32}$/);
    const path = 'assets/battle/vfx/' + row.file;
    assert.ok(HERO_SKILL_IMAGES.some(([key, file]) => key === stage && file === runtimeAtlas(path)));
    assert.ok(RUNTIME_RESOURCES.some(media => media.path === runtimeAtlas(path) && media.group === 'hero-skills'));
    const png = await readFile(new URL('../' + path, import.meta.url));
    assert.equal(png.toString('ascii', 12, 16), 'IHDR');
    assert.equal(png.readUInt32BE(16), row.frames * row.cell);
    assert.equal(png.readUInt32BE(20), row.rows.length * row.cell);
    assert.equal(png[25], 6);
  }
});

test('every hero on either team emits one facing-aware muzzle at the visible release point and time', () => {
  for (const [hero, { active }] of Object.entries(HERO_SKILL_PRESETS)) for (const team of ['ally', 'enemy'] as const) {
    const targetTeam = team === 'ally' ? 'enemy' : 'ally';
    const combat = new CombatSimulation({ carts, soldiers: [
      { id: 'shooter', hero: hero as keyof typeof HERO_SKILL_PRESETS, team, troop: 'guard', x: 360, y: 800 },
      { id: 'target', team: targetTeam, troop: 'guard', x: 470, y: team === 'ally' ? 620 : 970, maxHp: 1000 },
    ] }, () => .5);
    combat.soldiers[1].readyAt = Infinity;
    combat.soldiers[1].stats = { ...combat.soldiers[1].stats, moveSpeed: 0 };
    for (let i = 0; i < 100 && !combat.heroSkillCues.some(cue => cue.kind === 'muzzle'); i++) {
      assert.ok(combat.heroSkillCues.every(c => c.kind !== 'muzzle'), 'charging must not emit the release flash');
      combat.step();
    }
    const shot = combat.projectiles.find(p => p.heroWave?.style === active.currentFx);
    const muzzle = combat.heroSkillCues.filter(c => c.kind === 'muzzle');
    assert.equal(muzzle.length, 1, active.name);
    if (active.currentFx === 'thunder') {
      const chain = combat.heroSkillCues.find(cue => cue.kind === 'chain')!;
      assert.ok(chain && !shot);
      const { nodes, startedAt, until, ...source } = chain;
      assert.equal(nodes.length, 1);
      assert.equal(startedAt, combat.elapsed);
      assert.equal(until, startedAt + 5);
      assert.deepEqual(muzzle[0], { ...source, kind: 'muzzle' });
      continue;
    }
    assert.ok(shot?.heroCast);
    const socket = heroVisualCastSocket(shot.heroCast);
    assert.deepEqual(muzzle[0], { x: socket.x, y: socket.y, dirX: shot.dirX, dirY: shot.dirY,
      style: active.currentFx, at: combat.elapsed, kind: 'muzzle', depthY: shot.heroCast.y + 1,
      ...(hero === 'hero-guan-yu' && { jadeStage: 'big' }) });
  }
});

function emptyShot(style: keyof typeof HERO_SKILLS, variant: 'main' | 'split' = 'main'): Projectile {
  return { kind: 'wave', x: 400, y: 800, style, speed: 900, dirX: 1, dirY: 0, team: 'ally', damage: 10,
    targetId: 'enemy', traveled: 150, heroWave: { style, origin: { x: 250, y: 800 }, limit: 160, variant,
      canHitCart: false, hits: new Set() } };
}
const nobody: CombatBoard = { teams: { ally: [], enemy: [] }, carts: {}, entities: new Map() };

test('range exhaustion of projectiles and split children preserves a cosmetic trail at its exact final point', () => {
  for (const style of styles.filter(style => style !== 'thunder')) for (const variant of ['main', 'split'] as const) {
    const shot = emptyShot(style, variant), cues: HeroSkillCue[] = [], damage: Damage[] = [], spawned: Projectile[] = [];
    assert.equal(resolveHeroWave(nobody, shot, 16, 2, damage, cues, spawned), false);
    assert.deepEqual(damage, []);
    assert.deepEqual(spawned, []);
    assert.deepEqual(cues, [{ kind: 'dissolve', x: 410, y: 800, style, at: 2, dirX: 1, dirY: 0, core: true,
      trail: { speed: 900, traveled: 160, split: variant === 'split' } }]);
  }
});

test('legacy one-shot thunder uses endpoint afterglow and never paints a flying projectile', () => {
  const shot = emptyShot('thunder'), cues: HeroSkillCue[] = [], spawned: Projectile[] = [];
  const ctx = new Proxy({}, { get: () => () => assert.fail('thunder must not draw a flying projectile') }) as CanvasRenderingContext2D;
  const thunder = {} as CanvasImageSource;
  drawProjectile(ctx, shot, 1, undefined, true, { thunder });
  assert.equal(resolveHeroWave(nobody, shot, 10, 2, [], cues, spawned), false);
  assert.deepEqual(cues.map(cue => cue.kind), ['beam', 'dissolve']);
  assert.equal(cues[1].x, 410);
  assert.equal(cues[1].y, 800);
  assert.ok(cues[1].at > cues[0].at && cues[1].at < cues[0].at + heroCueLife(cues[0]));
  assert.deepEqual(spawned, []);
});

test('dissolve advances the pixels, keeps old trail positions on their path, and expires without a hit flash', () => {
  const muzzle = {} as CanvasImageSource, dissolve = {} as CanvasImageSource, particles = {} as CanvasImageSource;
  const frames: { image: CanvasImageSource; sx: number; x: number; alpha: number }[] = [];
  const art = { dissolve, muzzle, particles };
  const state = { globalAlpha: 1, x: 0, translate(x: number) { this.x = x; },
    drawImage(image: CanvasImageSource, sx: number) { frames.push({ image, sx, x: this.x, alpha: this.globalAlpha }); } };
  const ctx = new Proxy(state, { get: (target, key) => Reflect.get(target, key) ?? (() => {}) }) as unknown as CanvasRenderingContext2D;
  const muzzleCue = { x: 410, y: 800, at: 2, style: 'iron', dirX: 1, dirY: 0, kind: 'muzzle', depthY: 818 } as const;
  drawHeroSkillCue(ctx, art, muzzleCue, 2.06);
  assert.ok(frames[0].image === muzzle && frames[0].sx > 0 && frames[0].x === 410);
  frames.length = 0;
  const cue = { x: 410, y: 800, at: 2, style: 'iron', dirX: 1, dirY: 0, kind: 'dissolve', core: true,
    trail: { speed: 900, traveled: 160, split: false } } as const;
  const sample = (c: HeroSkillCue, time: number) => { frames.length = 0; drawHeroSkillCue(ctx, art, c, time); return [...frames]; };
  const start = sample(cue, 2), during = sample(cue, 2.095);
  assert.ok(start.some(f => f.image === dissolve && f.sx === 0));
  assert.ok(during.some(f => f.image === dissolve && f.sx > 0 && f.alpha < .83));
  const tails = start.filter(f => f.image === particles);
  assert.ok(tails.length > 0);
  assert.ok(during.filter(f => f.image === particles).every(f => tails.some(a => a.x === f.x && a.alpha > f.alpha)));
  const hitTail = sample({ ...cue, core: false }, 2.02);
  assert.ok(hitTail.length && hitTail.every(f => f.image === particles));
  assert.deepEqual(sample(cue, 2.3), []);
  assert.deepEqual(sample(muzzleCue, 2 + heroCueLife(muzzleCue) + COMBAT_STEP), []);
});
