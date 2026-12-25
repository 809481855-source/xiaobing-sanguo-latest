import assert from 'node:assert/strict';
import { runtimeAtlas } from '../src/battle/trimmed-atlas.ts';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { drawHeroSkillCue, drawLiveHeroWave } from '../src/battle/hero-skill-fx.ts';
import { heroSkillEnhanced as atlas } from '../src/battle/hero-skill-sequence.ts';
import { drawSkillBurst } from '../src/battle/skill-impact-fx.ts';
import { hitY } from '../src/battle/combat/damage.ts';
import { touchesHeroBurstArt } from '../src/battle/combat/hero-burst-mask.ts';
import { heroCueLife, resolveHeroWave } from '../src/battle/combat/hero-projectile.ts';
import { heroCastSocket, heroVisualCastSocket } from '../src/battle/combat/hero-skill-origin.ts';
import { HERO_DISSOLVE_TIME, HERO_SKILLS, isEnhancedHeroStyle } from '../src/battle/combat/hero-skill-rules.ts';
import type { CombatBoard, Damage, HeroSkillCue, Pos, Projectile, Soldier } from '../src/battle/combat/model.ts';
import { CombatSimulation } from '../src/battle/combat/simulation.ts';
import { ChallengeCombat } from '../src/challenge/combat.ts';
import { wechatAssetPath } from '../src/platform/wechat-package.ts';
import { HERO_SKILL_IMAGES } from '../src/resources.ts';
import { BATTLE_FORMATION } from './fixtures/battle.ts';

const batch = { twin: 'hero-liu-bei', iron: 'hero-cao-cao', shadow: 'hero-sima-yi', flame: 'hero-zhou-yu' } as const;
type Style = keyof typeof batch;
const styles = Object.keys(batch) as Style[];
const carts = {
  ally: { ...BATTLE_FORMATION.carts.ally, cannon: undefined },
  enemy: { ...BATTLE_FORMATION.carts.enemy, cannon: undefined },
};
const image = {} as CanvasImageSource;
const art = { enhanced: image };
const enemy = { id: 'dummy', team: 'enemy', troop: 'guard', x: 360, y: 560, maxHp: 1000 } as const;

function record() {
  const calls: number[][] = [], centers: number[][] = [];
  const ctx = new Proxy({
    drawImage(sheet: CanvasImageSource, ...args: number[]) { assert.equal(sheet, image); calls.push(args); },
    translate(x: number, y: number) { centers.push([x, y]); },
  }, { get: (obj, key) => Reflect.get(obj, key) ?? (() => {}) }) as unknown as CanvasRenderingContext2D;
  return { ctx, calls, centers };
}

function basicShot(style: Style, x = 300, y = 800, dirX = 1): Projectile {
  return { x, y, dirX, dirY: 0, style, targetId: enemy.id, speed: HERO_SKILLS[style].speed, kind: 'wave',
    team: dirX === 1 ? 'ally' : 'enemy', damage: 100, traveled: 0, launchedAt: 0,
    heroWave: { style, origin: { x, y }, variant: 'main', hits: new Set(), limit: 450, canHitCart: false } };
}

test('approved enhanced atlas is native-alpha, ships to both image loaders, and only replaces four heroes', async () => {
  const path = `assets/battle/vfx/${atlas.file}`;
  assert.deepEqual(Object.keys(atlas.styles), styles);
  assert.deepEqual(HERO_SKILL_IMAGES.find(([key]) => key === 'enhanced'), ['enhanced', runtimeAtlas(path)]);
  assert.ok(wechatAssetPath(runtimeAtlas(path)).startsWith('battle-assets/'));
  const bytes = await readFile(new URL('../' + path, import.meta.url));
  assert.equal(bytes.readUInt32BE(16), atlas.cell * atlas.frames);
  assert.equal(bytes.readUInt32BE(20), atlas.cell * 16);
  assert.equal(bytes[25], 6);
  const rows = styles.flatMap(style => Object.values(atlas.styles[style].phases).map(phase => phase.row));
  assert.equal(new Set(rows).size, 16);
  assert.deepEqual(styles.map(style => atlas.styles[style].imageJob), [
    'c29a2e4c8a724559949f778000f62853', '97bb4ba2030a42d39285ed9f38c60ca8',
    '9b955abe20294d33985601fe618ce7fa', '2317f3b7521740f89aec2b9685e8ed39',
  ]);
  assert.ok((['jade', 'thunder', 'halberd', 'wind', 'petal'] as const).every(style => !isEnhancedHeroStyle(style)));
});

for (const style of styles) test(`${style}: approved phases, stronger path particles, and full-size contact under crowd budget`, () => {
  const phase = atlas.styles[style].phases;
  const rule = HERO_SKILLS[style];
  const shot = basicShot(style);
  shot.traveled = 228;
  shot.x += shot.traveled;
  const low = record(), high = record();
  drawLiveHeroWave(low.ctx, shot, 1, undefined, false, art);
  drawLiveHeroWave(high.ctx, shot, 1, undefined, true, art);
  assert.ok(high.calls.length > low.calls.length);
  assert.ok(high.calls.slice(0, -1).every(args => args[1] === phase.dissolve.row * atlas.cell));
  const body = low.calls.at(-1)!;
  assert.equal(body[1], phase.flight.row * atlas.cell);
  assert.ok(Math.abs(body[6] * phase.flight.visible[0] - 2 * rule.along) < 1e-8);
  assert.ok(Math.abs(body[7] * phase.flight.visible[1] - 2 * rule.across) < 1e-8);
  assert.deepEqual(low.centers.at(-1), [shot.x, shot.y]);

  const base = { x: shot.x, y: shot.y, style, at: 1, dirX: 1, dirY: 0 };
  const muzzle = record();
  drawHeroSkillCue(muzzle.ctx, art, { ...base, kind: 'muzzle', depthY: 0 }, 1);
  assert.equal(muzzle.calls[0][1], phase.muzzle.row * atlas.cell);
  const hit = record();
  if (rule.burst) drawHeroSkillCue(hit.ctx, art, { ...base, kind: 'burst', radius: rule.burst }, 1);
  else drawSkillBurst(hit.ctx, { ...base, kind: 'wave', target: 'soldier', targetId: enemy.id, team: 'ally', damage: 20 }, 1, false, art);
  assert.equal(hit.calls[0][1], phase.hit.row * atlas.cell);
  assert.equal(hit.calls[0][0], style === 'flame' ? atlas.cell : 0);
  if (rule.burstAlong) assert.ok(Math.abs(hit.calls[0][6] * phase.hit.visible[0] - 2 * rule.burstAlong) < 1e-8);
  else {
    const full = record();
    drawSkillBurst(full.ctx, { ...base, kind: 'wave', target: 'soldier', targetId: enemy.id, team: 'ally', damage: 20 }, 1, true, art);
    assert.deepEqual(hit.calls, full.calls);
  }
  const tail = record();
  const residue = { ...base, kind: 'dissolve', core: true, trail: { speed: shot.speed, traveled: shot.traveled, split: false } } as const;
  drawHeroSkillCue(tail.ctx, art, residue, 1 + .035);
  assert.ok(tail.calls.every(args => args[1] === phase.dissolve.row * atlas.cell));
  assert.deepEqual(tail.centers.at(-1), [base.x, base.y]);
  assert.ok(heroCueLife(residue) > HERO_DISSOLVE_TIME);
  const ended = record();
  drawHeroSkillCue(ended.ctx, art, residue, 1 + heroCueLife(residue) + .01);
  assert.equal(ended.calls.length, 0);
});

function boardFor(shot: Projectile, units: Array<{ id: string; x: number; y: number; friend?: true }>) {
  const sim = new CombatSimulation({ carts, soldiers: units.map(unit => ({ ...enemy, ...unit, team:
    unit.friend ? shot.team : shot.team === 'ally' ? 'enemy' : 'ally' })) });
  // Fixture positions are damage centers, not sprite feet.
  sim.soldiers.forEach((unit, i) => { unit.y += units[i].y - hitY(unit); });
  const board: CombatBoard = { soldiers: sim.soldiers, carts: sim.carts,
    teams: { ally: sim.soldiers.filter(u => u.team === 'ally'), enemy: sim.soldiers.filter(u => u.team === 'enemy') },
    entities: new Map(sim.soldiers.map(u => [u.id, u])) };
  return board;
}

for (const style of styles) for (const direction of [1, -1]) test(`${style}, direction ${direction}: wider swept core hits the edge but not mere tail overlaps`, () => {
  const shot = basicShot(style, 360, 800, direction);
  const rule = HERO_SKILLS[style];
  const board = boardFor(shot, [
    { id: 'inside', x: 360 + direction * 170, y: 800 + rule.across },
    { id: 'outside', x: 360 + direction * 170, y: 950 },
    { id: 'friend', x: 360 + direction * 55, y: 800, friend: true },
    { id: 'hidden-behind-socket', x: 360 - direction * 39, y: 800 },
  ]);
  const damage: Damage[] = [], cues: HeroSkillCue[] = [];
  resolveHeroWave(board, shot, 220, 1, damage, cues, []);
  assert.deepEqual(damage.map(hit => hit.target.id), ['inside']);
  const burst = cues.find(cue => cue.kind === 'burst');
  assert.equal(!!burst, !!rule.burst);
  if (burst) assert.equal(burst.radius, rule.burst);
});

for (const style of ['shadow', 'flame'] as const) test(`${style}: splash uses the approved ground footprint around the real collision`, () => {
  const make = (extra: Array<{ id: string } & Pos> = []) => {
    const shot = basicShot(style, 150);
    const board = boardFor(shot, [{ id: enemy.id, x: 340, y: 800 }, ...extra]);
    const cues: HeroSkillCue[] = [], damage: Damage[] = [];
    resolveHeroWave(board, shot, 340, 1, damage, cues, []);
    return { cues, damage, radius: board.soldiers[0].radius };
  };
  const initial = make(), center = initial.cues.find(cue => cue.kind === 'burst')!;
  const rule = HERO_SKILLS[style], r = initial.radius;
  assert.equal(center.x, 340 - r, 'the blast is at the touched edge of the target, not the wave center');
  const tail = initial.cues.find(cue => cue.kind === 'dissolve')!;
  assert.ok(tail.x < center.x && !tail.core, 'the original trail is not moved to the blast center');
  const { damage, cues } = make([
    { id: 'inside-wide', x: center.x + rule.burstAlong! + r - 1, y: center.y },
    { id: 'outside-wide', x: center.x + rule.burstAlong! + r + 1, y: center.y },
    { id: 'inside-high', x: center.x, y: center.y + rule.burst + r - 1 },
    { id: 'outside-high', x: center.x, y: center.y - rule.burst - r - 1 },
  ]);
  assert.deepEqual(cues.find(cue => cue.kind === 'burst'), center);
  const expected: [string, number][] = [[enemy.id, 100]];
  if (touchesHeroBurstArt(style, rule.burstAlong! + r - 1, 0, r, rule.burst, rule.burstAlong!)) expected.push(['inside-wide', 44]);
  if (touchesHeroBurstArt(style, 0, rule.burst + r - 1, r, rule.burst, rule.burstAlong!)) expected.push(['inside-high', 44]);
  assert.deepEqual(damage.map(hit => [hit.target.id, hit.amount]), expected);
});

for (const style of styles) test(`${style}: exhausting range leaves residue without damage or a fake burst`, () => {
  const shot = basicShot(style);
  shot.heroWave!.limit = 140;
  const board = boardFor(shot, [{ id: enemy.id, x: 530, y: 940 }]);
  const cues: HeroSkillCue[] = [], damage: Damage[] = [];
  assert.equal(resolveHeroWave(board, shot, 300, 1, damage, cues, []), false);
  assert.deepEqual(damage, []);
  assert.equal(cues.length, 1);
  const [cue] = cues;
  assert.equal(cue.kind, 'dissolve');
  if (cue.kind === 'dissolve') {
    assert.equal(cue.core, true);
    assert.equal(cue.trail?.traveled, 140);
    assert.equal(cue.x, 440);
  }
});

class IsolatedChallenge extends ChallengeCombat {
  protected override beforeAttacks() {}
  dummy() {
    const commander = this.commanders!.ally;
    commander.nextWaveAt = this.carts.ally.cannon!.readyAt = Infinity;
    const { id: _id, ...unit } = enemy;
    return this.roster.spawnRecruit({ ...unit, y: Math.max(unit.y, this.heroAttackLines!.near) }, 0);
  }
}
function freeze(unit: Soldier) {
  unit.readyAt = Infinity;
  unit.stats = { ...unit.stats, moveSpeed: 0 };
}
for (const mode of ['versus', 'challenge'] as const) for (const style of styles) test(`${mode}: ${style} releases, keeps cart priority and lands real damage through CombatCore`, () => {
  const hero = { id: 'caster', team: 'ally', x: 360, y: 1020, troop: 'guard', hero: batch[style] } as const;
  const battle = mode === 'challenge' ? new IsolatedChallenge([hero], () => .5) :
    new CombatSimulation({ soldiers: [hero, enemy], carts }, () => .5);
  const dummy = battle instanceof IsolatedChallenge ? battle.dummy() : battle.soldiers[1];
  freeze(dummy);
  let released = false;
  for (let i = 0; i < 180 && dummy.hp === dummy.maxHp; i++) {
    battle.step();
    const muzzle = battle.heroSkillCues.find(cue => cue.kind === 'muzzle' && cue.style === style);
    if (muzzle && !released) {
      const shot = battle.projectiles.find(shot => shot.heroWave?.style === style)!;
      assert.equal(shot.targetId, dummy.id);
      assert.ok(shot.heroCast);
      const origin = heroCastSocket(shot.heroCast);
      assert.deepEqual(shot.heroWave!.origin, { x: origin.x, y: origin.y });
      const visual = heroVisualCastSocket(shot.heroCast);
      assert.deepEqual([muzzle.x, muzzle.y], [visual.x, visual.y]);
      released = true;
    }
  }
  assert.ok(released);
  assert.ok(dummy.hp < dummy.maxHp);
  assert.ok(battle.impacts.some(hit => hit.targetId === dummy.id && hit.style === style));
});
