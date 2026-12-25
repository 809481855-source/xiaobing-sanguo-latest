import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { BattleRoster } from '../src/battle/combat/roster.ts';
import { JADE_DOUBLE_SLASH, armGuanYuFollowUp, releaseGuanYuFollowUps } from '../src/battle/combat/normal-skills/guan-yu.ts';
import { drawGuanYuContact, guanYuNormalVfx } from '../src/battle/guan-yu-normal-fx.ts';
import type { HeroSkillCue, Projectile } from '../src/battle/combat/model.ts';
import { BATTLE_FORMATION } from './fixtures/battle.ts';

function fixture() {
  const board = new BattleRoster({ carts: BATTLE_FORMATION.carts, soldiers: [
    { id: 'guan', hero: 'hero-guan-yu', team: 'ally', troop: 'lancer', x: 320, y: 875 },
  ] }, () => .99);
  const [source] = board.soldiers;
  const shot: Projectile = { kind: 'wave', team: 'ally', style: 'jade', targetId: 'enemy',
    sourceHeroId: source.id, damage: 100, speed: 1000, x: 350, y: 831, dirX: 1, dirY: 0,
    heroCast: { hero: 'hero-guan-yu', x: 320, y: 875, projectileY: 831, targetDistance: 120, dirX: 1, dirY: 0 },
    heroWave: { style: 'jade', limit: 205, origin: { x: 350, y: 831 }, variant: 'main', hits: new Set(), canHitCart: false } };
  return { board, source, shot };
}

test('the independent Guan Yu ordinary module reserves unequal damage and emits the second slash at its own tick', () => {
  const { board, shot } = fixture();
  const follow = armGuanYuFollowUp(shot, 1, 120, 85)!;
  assert.ok(follow);
  assert.equal(shot.damage, 65);
  assert.equal(follow.shot.damage, 35);
  assert.equal(follow.at, 1 + JADE_DOUBLE_SLASH.gap);
  assert.equal(follow.shot.heroWave.limit, 120 + 85 * JADE_DOUBLE_SLASH.smallScale);
  assert.notEqual(follow.shot.heroWave.hits, shot.heroWave!.hits);
  const queue = [follow], live: Projectile[] = [], cues: HeroSkillCue[] = [];
  releaseGuanYuFollowUps(board, queue, live, cues, follow.at - .01);
  assert.equal(live.length, 0);
  assert.equal(cues.length, 0);
  releaseGuanYuFollowUps(board, queue, live, cues, follow.at);
  assert.equal(queue.length, 0);
  assert.equal(live.length, 1);
  assert.equal(live[0].launchedAt, follow.at);
  assert.equal(cues[0].kind, 'muzzle');
});

test('a caster removed before the second release leaves no projectile or release flash', () => {
  const { board, source, shot } = fixture();
  const follow = armGuanYuFollowUp(shot, 1, 120, 85)!;
  source.hp = 0;
  const queue = [follow], live: Projectile[] = [], cues: HeroSkillCue[] = [];
  releaseGuanYuFollowUps(board, queue, live, cues, follow.at);
  assert.equal(queue.length, 0);
  assert.deepEqual(live, []);
  assert.deepEqual(cues, []);
});

test('the two contacts use separate strips from the ordinary atlas and expire without a lingering mark', async () => {
  const { guanYuNormal: meta } = guanYuNormalVfx;
  const img = {} as CanvasImageSource;
  const cells: number[][] = [];
  const ctx = { save() {}, restore() {}, rotate() {}, translate() {},
    drawImage(_src: CanvasImageSource, x: number, y: number) { cells.push([x, y]); } } as unknown as CanvasRenderingContext2D;
  const point = { x: 330, y: 830 }, direction = { dirX: 1, dirY: 0 };
  drawGuanYuContact(ctx, img, 'big', point, direction, -.01, true);
  drawGuanYuContact(ctx, img, 'big', point, direction, 0, true);
  drawGuanYuContact(ctx, img, 'small', point, direction, 0, true);
  drawGuanYuContact(ctx, img, 'small', point, direction, .20, true);
  assert.deepEqual(cells, [[0, 4 * meta.cell], [0, 4 * meta.cell], [0, 5 * meta.cell], [0, 5 * meta.cell]]);
  const atlas = await readFile(new URL(`../assets/battle/vfx/${meta.file}`, import.meta.url));
  assert.equal(atlas.toString('ascii', 8, 12), 'WEBP');
});

test('both ordinary hit flashes keep bright cels readable under the low-detail budget and still fade', () => {
  const art = {} as CanvasImageSource;
  const point = { x: 312, y: 650 }, direction = { dirX: 1, dirY: 0 };
  for (const stage of ['big', 'small'] as const) {
    const paint = (detailed: boolean) => {
      let alpha = 0;
      const entries: { col: number; row: number; width: number; alpha: number }[] = [];
      const ctx = {
        save() {}, restore() {}, rotate() {},
        translate(x: number, y: number) { assert.deepEqual([x, y], [point.x, point.y]); },
        get globalAlpha() { return alpha; },
        set globalAlpha(value: number) { alpha = value; },
        drawImage(_sheet: CanvasImageSource, sx: number, sy: number, sw: number, sh: number,
          _dx: number, _dy: number, dw: number, dh: number) {
          assert.equal(dw, dh);
          entries.push({ col: sx / sw, row: sy / sh, width: dw, alpha });
        },
      } as unknown as CanvasRenderingContext2D;
      for (const age of [-.005, .025, .058, .091, .130, .171, .190]) {
        drawGuanYuContact(ctx, art, stage, point, direction, age, detailed);
      }
      return entries;
    };
    // These ages sample successive 30-Hz paints after the first paint arrives 25 ms after contact.
    const full = paint(true);
    assert.deepEqual(paint(false), full);
    assert.deepEqual(full.map(entry => entry.col), [0, 0, 1, 1, 1, 1, 2, 3]);
    const small = stage === 'small';
    const mainSize = 192 * (small ? 1.27 : 1.08);
    assert.ok(full.every(e => e.row === (small ? 5 : 4)));
    for (const i of [0, 2, 4]) {
      const [glint, main] = [full[i], full[i + 1]];
      assert.equal(main.width, mainSize);
      assert.ok(Math.abs(glint.width - mainSize * .78) < 1e-8);
      assert.equal(glint.alpha, main.alpha * (small ? .80 : .68));
      assert.ok(main.alpha >= .68);
    }
    assert.ok(full.slice(6).every(e => e.width === mainSize));
    assert.ok(full[5].alpha > full[6].alpha && full[6].alpha > full[7].alpha && full[7].alpha > 0);
  }
});
