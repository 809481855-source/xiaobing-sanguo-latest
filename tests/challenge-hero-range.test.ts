import assert from 'node:assert/strict';
import test from 'node:test';
import type { HeroSprite } from '../src/battle/catalog.ts';
import { attackStyle } from '../src/battle/combat/attack-style.ts';
import { HERO_TROOPS } from '../src/battle/combat/heroes.ts';
import { DEFENSE_HERO_ATTACK_LINES as lines, heroAttackRadius } from '../src/battle/combat/hero-attack-range.ts';
import { BattleGame } from '../src/battle/game.ts';
import { drawField } from '../src/battle/field.ts';
import { battleLayout } from '../src/battle/layout.ts';
import { ChallengeCombat } from '../src/challenge/combat.ts';
import { ChallengeState } from '../src/challenge/state.ts';

const far = ['hero-zhuge-liang', 'hero-sima-yi', 'hero-diao-chan'] as const;
const mid = ['hero-cao-cao', 'hero-guan-yu', 'hero-zhou-yu', 'hero-zhang-fei'] as const;
const near = ['hero-liu-bei', 'hero-lu-bu'] as const;
const styles = (heroes: readonly HeroSprite[]) => new Set(heroes.map(hero => attackStyle(HERO_TROOPS[hero], hero)));

class DefenseFixture extends ChallengeCombat {
  constructor(heroes: readonly HeroSprite[], keepLordAttack = false) {
    super([], () => .5);
    this.commanders!.ally.nextWaveAt = Infinity;
    if (!keepLordAttack) {
      this.carts.ally.cannon!.readyAt = Infinity;
    }
    heroes.forEach(hero => this.roster.recruitGeneral({ id: hero, x: 360, y: 960, team: 'ally' }, hero, HERO_TROOPS[hero], 0));
  }

  protected override beforeAttacks() {} // Keep just the controlled targets.

  addEnemy(y: number, x = 360) {
    return this.roster.spawnRecruit({ x, y, troop: 'guard', team: 'enemy' }, this.elapsed, undefined,
      { maxHp: 100_000, moveSpeed: 0, elite: false });
  }

  advance(ticks: number) {
    const launched = new Set<string>();
    for (let i = 0; i < ticks; i++) {
      this.step();
      for (const cue of this.heroSkillCues) if (cue.kind === 'muzzle' && cue.at === this.elapsed) launched.add(cue.style);
    }
    return launched;
  }
}

test('the nine generals open fire in three bands as the enemy enters each range', () => {
  const all = [...far, ...mid, ...near];
  const cases: [number, readonly HeroSprite[]][] = [
    [lines.far - 1, []], [lines.far, far], [lines.mid - 1, far],
    [lines.mid, [...far, ...mid]], [lines.near - 1, [...far, ...mid]], [lines.near, all],
  ];
  // Each boundary gets a fresh roster: a live thunder channel does not emit another muzzle cue.
  for (const [y, eligible] of cases) {
    const combat = new DefenseFixture(all);
    combat.addEnemy(y);
    assert.deepEqual(combat.advance(180), styles(eligible), `attack styles at enemy y=${y}`);
  }
});

test('a target pushed out of range cancels an unreleased strike', () => {
  const combat = new DefenseFixture(['hero-diao-chan']);
  const enemy = combat.addEnemy(lines.far);
  combat.advance(47);
  const [general] = combat.soldiers;
  assert.ok(general.swingAt !== undefined && general.swingAt > combat.elapsed);
  enemy.y = lines.far - 2;
  assert.deepEqual(combat.advance(100), new Set());
  assert.equal(general.swingAt, undefined);
  enemy.y = lines.far;
  assert.deepEqual(combat.advance(120), styles(['hero-diao-chan']));
});

test('Zhang Fei can start chaining at mid range, but cannot reopen the channel outside it', () => {
  const combat = new DefenseFixture(['hero-zhang-fei']);
  const primary = combat.addEnemy(lines.mid, 360);
  const hop = combat.addEnemy(lines.mid - 35, 430);
  combat.advance(65);
  const [general] = combat.soldiers;
  assert.deepEqual(general.thunderCast?.targets, [primary.id, hop.id]);
  const hp = hop.hp;
  primary.y = lines.mid - 1;
  combat.advance(60);
  assert.deepEqual(general.thunderCast?.targets, []);
  assert.equal(hop.hp, hp);
});

test("the cart still fires cannon shells outside a close-range general's circle", () => {
  const combat = new DefenseFixture(['hero-lu-bu'], true);
  combat.addEnemy(lines.near - 5);
  assert.deepEqual(combat.advance(90), new Set());
  assert.ok(combat.carts.ally.cannon?.flash);
  assert.ok(combat.projectiles.some(shot => shot.kind === 'shell'));
});

test('a flank enemy on the old horizontal boundary must move inside the actual circle', () => {
  const combat = new DefenseFixture(['hero-lu-bu']);
  const [general] = combat.soldiers;
  const enemy = combat.addEnemy(lines.near, general.x + 100);
  assert.deepEqual(combat.advance(120), new Set());
  enemy.y = lines.near + 20;
  assert.deepEqual(combat.advance(120), styles(['hero-lu-bu']));
});

test('pressing a deployed hero shows only its own translucent red dashed circle and tapping again clears it', async () => {
  const view = { width: 390, height: 844, dpr: 1 };
  const layout = battleLayout(view);
  const rings: { circle: number[]; alpha: number; dash: number[] }[] = [];
  const ctx = new Proxy({
    circle: [] as number[], dash: [] as number[], globalAlpha: 1, strokeStyle: '',
    beginPath() { this.circle = []; },
    arc(...circle: number[]) { this.circle = circle; },
    setLineDash(dash: number[]) { this.dash = dash; },
    stroke() {
      if (this.strokeStyle === '#d92d32' && this.circle.length) rings.push({ circle: this.circle, alpha: this.globalAlpha, dash: this.dash });
    },
  }, { get: (target, key) => Reflect.get(target, key) ?? (() => {}) }) as unknown as CanvasRenderingContext2D;
  const game = new BattleGame({ surface: { width: 0, height: 0 }, context: ctx, requestFrame: () => {},
    loadImage: async () => ({} as CanvasImageSource), manualBattleStart: true });
  game.resize(view);
  await game.load();
  await game.preloadBattle();
  game.act('enter'); game.act('mode-challenge'); game.act('start');
  const state = (game as unknown as { challenge: ChallengeState }).challenge;
  state.combat = new DefenseFixture(['hero-zhuge-liang', 'hero-lu-bu', 'hero-zhang-fei']);
  const [long, short, zhangFei] = state.combat.soldiers;
  long.x = 245;
  short.x = 473;
  zhangFei.x = 360;
  const tap = (x: number, y: number) => {
    const screen = layout.toScreen(x, y);
    game.press(screen.x, screen.y);
  };
  const draw = () => {
    rings.length = 0;
    drawField(ctx, {}, state, layout, view);
    return rings.map(({ circle }) => circle.slice(0, 3));
  };
  assert.deepEqual(draw(), []);
  tap(long.x, long.y - 37);
  assert.deepEqual(draw(), [[long.x, long.y, heroAttackRadius(state.combat, long)]]);
  assert.ok(rings[0].alpha > 0 && rings[0].alpha < 1);
  assert.deepEqual(rings[0].dash, [16, 12]);
  tap(short.x, short.y - 37);
  assert.deepEqual(draw(), [[short.x, short.y, heroAttackRadius(state.combat, short)]]);
  tap(short.x, short.y - 37);
  assert.deepEqual(draw(), []);
  tap(zhangFei.x, zhangFei.y - 37);
  assert.deepEqual(draw(), [[zhangFei.x, zhangFei.y, zhangFei.y - lines.mid]]);
  tap(360, 720);
  assert.deepEqual(draw(), []);
});
