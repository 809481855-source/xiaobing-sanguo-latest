import assert from 'node:assert/strict';
import test from 'node:test';
import { BattleGame } from '../src/battle/game.ts';
import { COMBAT_STEP } from '../src/battle/combat/config.ts';
import { createBattleFormation } from '../src/battle/combat/formation.ts';
import type { HeroUltimateRules } from '../src/battle/combat/hero-ultimate.ts';
import type { Damage, SoldierSpawn } from '../src/battle/combat/model.ts';
import { CombatSimulation } from '../src/battle/combat/simulation.ts';
import { drawField } from '../src/battle/field.ts';
import { battleLayout } from '../src/battle/layout.ts';
import { BattleState } from '../src/battle/state.ts';
import { ChallengeCombat } from '../src/challenge/combat.ts';
import { ChallengeState } from '../src/challenge/state.ts';

const spawn = { id: 'guan', hero: 'hero-guan-yu', troop: 'guard', x: 360, y: 965, team: 'ally' } as const satisfies SoldierSpawn;
const target = { id: 'target', troop: 'guard', x: 360, y: 840, team: 'enemy', maxHp: 1 } as const satisfies SoldierSpawn;
const GUAN = spawn.hero;
const formation = createBattleFormation(() => .5);
const rules = (release: () => void = () => {}): HeroUltimateRules => ({
  [GUAN]: { hitsToReady: 1, chargeSeconds: 1, release },
});

class VersusFixture extends CombatSimulation {
  readonly queued: Damage[] = [];
  protected override readonly heroUltimateRules: HeroUltimateRules;
  constructor(heroUltimateRules = rules(), enemies: readonly SoldierSpawn[] = [target]) {
    super({ soldiers: [spawn, ...enemies], carts: {
      ally: { ...formation.carts.ally, cannon: undefined }, enemy: { ...formation.carts.enemy, cannon: undefined },
    } }, () => .5);
    this.heroUltimateRules = heroUltimateRules;
  }
  protected override appendModeDamage(damage: Damage[]) { damage.push(...this.queued.splice(0)); }
}

class DefenseFixture extends ChallengeCombat {
  protected override readonly heroUltimateRules: HeroUltimateRules;
  constructor(heroUltimateRules = rules()) {
    super([], () => .5);
    this.heroUltimateRules = heroUltimateRules;
    this.roster.recruitGeneral(spawn, GUAN, spawn.troop, 0);
    this.roster.spawnRecruit(target, 0, undefined, { maxHp: 1, moveSpeed: 0 });
    this.commanders!.ally.nextWaveAt = Infinity;
    this.carts.ally.cannon!.readyAt = Infinity;
    this.soldiers[0].y = spawn.y;
  }
  protected override beforeAttacks() {}
}

test('damage events do not shorten the independent Guan Yu cooldown', () => {
  const combat = new VersusFixture(HERO_ULTIMATE_RULES, [
    { ...target, id: 'troop', maxHp: 1000 }, { ...target, id: 'enemy-hero', hero: GUAN, maxHp: 1000 },
    { ...target, id: 'overkill' }, { ...target, id: 'friendly', team: 'ally', maxHp: 1000 },
  ]);
  const [hero, troop, general, overkill, friendly] = combat.soldiers;
  for (const unit of combat.soldiers) unit.readyAt = Infinity;
  combat.queued.push(
    { target: troop, kind: 'wave', amount: 1, team: 'ally', sourceHeroId: hero.id },
    { target: general, kind: 'wave', amount: 1, team: 'ally', sourceHeroId: hero.id },
    { target: troop, kind: 'wave', amount: 1, team: 'ally' },
    { target: overkill, kind: 'shell', amount: 1, team: 'ally' },
    { target: overkill, kind: 'wave', amount: 1, team: 'ally', sourceHeroId: hero.id },
    { target: friendly, kind: 'wave', amount: 1, team: 'ally', sourceHeroId: hero.id },
    { target: combat.carts.enemy, kind: 'wave', amount: 1, team: 'ally', sourceHeroId: hero.id },
    { target: troop, kind: 'wave', amount: 0, team: 'ally', sourceHeroId: hero.id },
  );
  combat.step();
  assert.ok(hero.heroUltimate?.cooldownReadyAt !== undefined);
  assert.equal(hero.heroUltimate.cooldownReadyAt, combat.elapsed + 15);
  assert.equal(combat.actHeroUltimate(hero.id), false);
  assert.ok(troop.hp > 0 && general.hp > 0, 'a hit does not have to kill');
  assert.equal(combat.deaths[0].killerHeroId, undefined);
});

test('a lethal hit on the release tick cancels the ultimate', () => {
  const combat = new VersusFixture(rules(() => assert.fail('dead hero released')));
  const [hero, troop] = combat.soldiers;
  combat.queued.push({ target: troop, kind: 'wave', amount: 1, team: 'ally', sourceHeroId: hero.id });
  combat.step();
  hero.heroUltimate!.cooldownReadyAt = combat.elapsed;
  assert.ok(combat.actHeroUltimate(hero.id));
  for (let i = 0; i < 59; i++) combat.step();
  combat.queued.push({ target: hero, kind: 'wave', amount: hero.hp, team: 'enemy' });
  combat.step();
  assert.equal(hero.hp, 0);
  assert.equal(hero.heroUltimate, undefined);
  assert.equal(combat.actHeroUltimate(hero.id), false);
});

for (const mode of ['versus', 'challenge'] as const) {
  test(`${mode}: field tap after cooldown casts once on the 60th combat tick`, async () => {
    const view = { width: 390, height: 844, dpr: 1 };
    const layout = battleLayout(view);
    const labels: string[] = [];
    const ctx = new Proxy({ fillText: (label: string) => labels.push(label) }, {
      get: (object, key) => Reflect.get(object, key) ?? (() => {}),
    }) as unknown as CanvasRenderingContext2D;
    const game = new BattleGame({ surface: { width: 0, height: 0 }, context: ctx, requestFrame: () => {},
      loadImage: async () => ({} as CanvasImageSource), manualBattleStart: true });
    game.resize(view);
    await game.load();
    await game.preloadBattle();
    game.act('enter'); game.act(`mode-${mode}`); game.act('start');
    const internals = game as unknown as { state: BattleState; challenge: ChallengeState };
    const releases: number[] = [];
    const profile: HeroUltimateRules = { [GUAN]: { hitsToReady: 1, chargeSeconds: 1, release: (_unit, { time }) => releases.push(time) } };
    const state = mode === 'versus' ? internals.state : internals.challenge;
    const combat = mode === 'versus' ? internals.state.combat = new VersusFixture(profile) : internals.challenge.combat = new DefenseFixture(profile);
    const hero = combat.soldiers[0];
    const tap = () => { const point = layout.toScreen(hero.x, hero.y - 38); game.press(point.x, point.y); };
    tap();
    assert.equal(hero.heroUltimate?.cast, undefined);
    for (let i = 0; i < 180 && !combat.deaths.length; i++) combat.step();
    assert.equal(combat.deaths[0]?.killerHeroId, hero.id);
    assert.equal(combat.actHeroUltimate(hero.id), false, 'hit cannot bypass cooldown');
    hero.heroUltimate!.cooldownReadyAt = combat.elapsed;
    drawField(ctx, {}, state, layout, view);
    assert.ok(!labels.some(label => label.includes("/") || label === "点击释放" || label === "蓄力"), "ultimate progress and prompts are hidden");
    assert.equal(state.phase, 'running');
    tap();
    const cast = hero.heroUltimate?.cast;
    assert.ok(cast, 'world-space tap starts the ultimate');
    assert.equal(hero.heroUltimate?.hits, 0);
    tap();
    assert.equal(hero.heroUltimate?.cast, cast);
    game.act('pause');
    const stoppedAt = combat.elapsed;
    state.advance(2);
    assert.equal(combat.elapsed, stoppedAt);
    assert.deepEqual(releases, []);
    game.act('resume');
    for (let i = 0; i < 59; i++) state.advance(COMBAT_STEP);
    assert.equal(hero.swingAt, undefined);
    assert.deepEqual(releases, []);
    state.advance(COMBAT_STEP);
    assert.equal(releases.length, 1);
    assert.ok(Math.abs(releases[0] - cast.releaseAt) < 1e-8);
    assert.equal(hero.heroUltimate?.cast, undefined);
    for (let i = 0; i < 120; i++) state.advance(COMBAT_STEP);
    assert.equal(releases.length, 1);
  });
}
import { HERO_ULTIMATE_RULES, heroUltimateReady } from '../src/battle/combat/hero-ultimate.ts';

test('eight nonlethal hits do not bypass Guan Yu cooldown; clicking when ready releases once', () => {
  const combat = new VersusFixture(HERO_ULTIMATE_RULES, [{ ...target, maxHp: 1000 }]);
  const [hero, troop] = combat.soldiers;
  hero.readyAt = troop.readyAt = Infinity;
  for (let i = 0; i < 7; i++) {
    combat.queued.push({ target: troop, kind: 'wave', amount: 1, team: 'ally', sourceHeroId: hero.id });
    combat.step();
  }
  const deadline = hero.heroUltimate!.cooldownReadyAt!;
  assert.equal(combat.actHeroUltimate(hero.id), false);
  combat.queued.push({ target: troop, kind: 'wave', amount: 1, team: 'ally', sourceHeroId: hero.id });
  combat.step();
  assert.equal(hero.heroUltimate?.cooldownReadyAt, deadline);
  assert.equal(combat.actHeroUltimate(hero.id), false);
  assert.equal(troop.hp, 992, 'the eight hits need not kill the enemy');
  while (combat.elapsed + 1e-8 < deadline) combat.step();
  assert.equal(combat.tornadoes.length, 0);
  assert.ok(combat.actHeroUltimate(hero.id));
  for (let i = 0; i < 59; i++) combat.step();
  assert.equal(combat.tornadoes.length, 0);
  combat.step();
  assert.ok(hero.heroUltimate?.cast?.guan, 'the hero enters the spin state');
  assert.equal(combat.tornadoes.length, 0, 'no detached tornado is created');
  assert.equal(hero.heroUltimate?.hits, 0);
});

test('CD countdown remains visible before readiness without drawing the rejected aura', () => {
  const combat = new VersusFixture(HERO_ULTIMATE_RULES, [{ ...target, maxHp: 1000 }]);
  const [hero, troop] = combat.soldiers;
  hero.readyAt = troop.readyAt = Infinity;
  const aura = {} as CanvasImageSource, labels: string[] = [], images: CanvasImageSource[] = [], rectangles: number[][] = [];
  const context = {
    fillText: (text: string) => labels.push(text),
    strokeText: (text: string) => labels.push(text),
    drawImage: (image: CanvasImageSource) => images.push(image),
    fillRect: (...args: number[]) => rectangles.push(args),
  };
  const ctx = new Proxy(context, { get: (object, key) => Reflect.get(object, key) ?? (() => {}) }) as unknown as CanvasRenderingContext2D;
  const view = { width: 390, height: 844, dpr: 1 };
  const paint = () => {
    labels.length = 0; images.length = 0; rectangles.length = 0;
    drawField(ctx, { heroUltimates: { ready: aura } },
      { combat, phase: 'running', elapsed: combat.elapsed, debrisTime: combat.elapsed }, battleLayout(view), view);
  };
  for (let i = 0; i < 7; i++) {
    combat.queued.push({ target: troop, kind: 'wave', team: 'ally', amount: 1, sourceHeroId: hero.id });
    combat.step();
  }
  paint();
  assert.ok(!images.includes(aura), 'no ready aura before the cooldown');
  assert.ok(labels.some(text => /s$/.test(text)), 'cooldown seconds are visible');
  combat.queued.push({ target: troop, kind: 'wave', team: 'ally', amount: 1, sourceHeroId: hero.id });
  combat.step();
  const deadline = hero.heroUltimate!.cooldownReadyAt!;
  assert.equal(combat.actHeroUltimate(hero.id), false);
  while (combat.elapsed + 1e-8 < deadline) combat.step();
  paint();
  assert.ok(!images.includes(aura), 'the rejected aura is not painted at the CD deadline');
  assert.ok(!labels.some(text => text.includes('/') || text === '\u70b9\u51fb\u91ca\u653e' || text === '\u84c4\u529b'));
  assert.ok(!rectangles.some(rect => rect[2] === 54 && rect[3] === 5), 'ultimate meter fill is not painted');
});

test('Guan charge orb is visible during windup but absent throughout spin and return', () => {
  const combat = new VersusFixture(HERO_ULTIMATE_RULES, [{ ...target, maxHp: 10000 }]);
  const [hero, troop] = combat.soldiers;
  hero.readyAt = troop.readyAt = Infinity;
  const orb = {} as CanvasImageSource, images: CanvasImageSource[] = [];
  const context = { drawImage: (image: CanvasImageSource) => images.push(image) };
  const ctx = new Proxy(context, { get: (object, key) => Reflect.get(object, key) ?? (() => {}) }) as unknown as CanvasRenderingContext2D;
  const view = { width: 390, height: 844, dpr: 1 };
  const paint = () => {
    images.length = 0;
    drawField(ctx, { heroUltimates: { charge: orb } },
      { combat, phase: 'running', elapsed: combat.elapsed, debrisTime: combat.elapsed }, battleLayout(view), view);
    return images.includes(orb);
  };
  combat.step(); // Initialize the production ultimate state.
  hero.heroUltimate!.cooldownReadyAt = combat.elapsed;
  assert.ok(combat.actHeroUltimate(hero.id));
  assert.ok(paint(), 'the existing charge orb remains before spinning');
  for (let i = 0; i < 70; i++) combat.step();
  assert.ok(hero.heroUltimate?.cast?.guan, 'spin is active');
  assert.equal(paint(), false, 'the charge orb is not drawn over the spinning hero');
  for (let i = 0; i < 360 && hero.heroUltimate?.cast; i++) {
    combat.step();
    if (hero.heroUltimate?.cast) assert.equal(paint(), false, 'no orb during spin or return');
  }
});

test('an already-fired attack during windup does not shorten the next cooldown', () => {
  const combat = new VersusFixture(HERO_ULTIMATE_RULES, [{ ...target, maxHp: 1000 }]);
  const [hero, troop] = combat.soldiers;
  hero.readyAt = troop.readyAt = Infinity;
  combat.step(); hero.heroUltimate!.cooldownReadyAt = combat.elapsed;
  assert.ok(combat.actHeroUltimate(hero.id));
  const deadline = hero.heroUltimate!.cooldownReadyAt;
  combat.queued.push({ target: troop, kind: 'wave', team: 'ally', amount: 1, sourceHeroId: hero.id });
  combat.step();
  assert.equal(hero.heroUltimate?.cooldownReadyAt, deadline);
  assert.ok(hero.heroUltimate?.cast);
  for (let i = 0; i < 59; i++) combat.step();
  assert.ok(hero.heroUltimate?.cast?.guan);
  assert.equal(hero.heroUltimate?.cooldownReadyAt, deadline, 'windup damage does not affect CD');
});

test('the spinning hero deals real damage without shortening its cooldown', () => {
  const combat = new VersusFixture(HERO_ULTIMATE_RULES, [{ ...target, x: 360, y: 950, maxHp: 1000 }]);
  const [hero, troop] = combat.soldiers;
  hero.readyAt = troop.readyAt = Infinity;
  combat.step();
  hero.heroUltimate!.cooldownReadyAt = combat.elapsed;
  assert.ok(combat.actHeroUltimate(hero.id));
  const deadline = hero.heroUltimate!.cooldownReadyAt;
  for (let i = 0; i < 60; i++) combat.step();
  assert.equal(hero.heroUltimate?.hits, 0);
  combat.step();
  assert.equal(hero.heroUltimate?.cooldownReadyAt, deadline);
  assert.equal(troop.hp, 950);
  for (let i = 0; i < 29; i++) combat.step();
  assert.equal(hero.heroUltimate?.cooldownReadyAt, deadline, 'damage ticks do not shorten CD');
});

class RealDefenseUltimateFixture extends DefenseFixture {
  constructor() {
    super(HERO_ULTIMATE_RULES);
    for (let i = 1; i < 12; i++) {
      this.roster.spawnRecruit({ ...target, id: `real-enemy-${i}`, x: 220 + i * 24, y: 780 + i % 2 * 40 }, 0, undefined, { maxHp: 1, moveSpeed: 0 });
    }
    for (const unit of this.soldiers) if (unit.team === 'enemy') { unit.entry = undefined; unit.anchored = true; unit.readyAt = Infinity; }
  }
}

test('production Guan Yu can cast after cooldown in versus and challenge', () => {
  const enemies = Array.from({ length: 12 }, (_, i) => ({ ...target, id: `real-enemy-${i}`, x: 220 + i * 24, y: 780 + i % 2 * 40, anchored: true }));
  const versus = new VersusFixture(HERO_ULTIMATE_RULES, enemies);
  for (const unit of versus.soldiers) if (unit.team === 'enemy') unit.readyAt = Infinity;
  for (const [mode, combat] of [['versus', versus], ['challenge', new RealDefenseUltimateFixture()]] as const) {
    const hero = combat.soldiers[0];
    for (let i = 0; i < 3600 && !heroUltimateReady(hero.heroUltimate, combat.elapsed) && !combat.result; i++) combat.step();
    assert.ok(heroUltimateReady(hero.heroUltimate, combat.elapsed), `${mode}: cooldown becomes ready`);
    assert.equal(combat.tornadoes.length, 0, `${mode}: no automatic release`);
    assert.ok(combat.actHeroUltimate(hero.id), `${mode}: a ready hero accepts the click action`);
    for (let i = 0; i < 60; i++) combat.step();
    assert.ok(hero.heroUltimate?.cast?.guan, `${mode}: the hero enters spin after charging`);
    assert.equal(combat.tornadoes.length, 0, `${mode}: no detached tornado`);
  }
});


for (const mode of ['versus', 'challenge'] as const) {
  test(`${mode}: normal draft, cooldown and tapping the hero start the real spin`, async () => {
    let seed = mode === 'versus' ? 9 : 1;
    const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 0x100000000);
    const view = { width: 390, height: 844, dpr: 1 };
    const ctx = new Proxy({}, { get: () => () => {} }) as unknown as CanvasRenderingContext2D;
    const game = new BattleGame({ surface: { width: 0, height: 0 }, context: ctx, requestFrame: () => {},
      loadImage: async () => ({} as CanvasImageSource), manualBattleStart: true });
    game.resize(view); await game.load(); await game.preloadBattle();
    game.act('enter'); game.act(`mode-${mode}`);
    const internals = game as unknown as { state: BattleState; challenge: ChallengeState };
    if (mode === 'versus') internals.state = new BattleState(undefined, () => random, true);
    else internals.challenge = new ChallengeState(random, true);
    game.act('start');
    const state = mode === 'versus' ? internals.state : internals.challenge;
    for (let i = 0; i < 40; i++) state.advance(COMBAT_STEP);
    game.act('refresh-heroes');
    const card = state.combat.progression!.cards.findIndex(offer => offer.hero === GUAN && offer.kind === 'recruit');
    assert.ok(card >= 0, 'normal seeded hero draft offers Guan Yu');
    game.act(`hero-card-${card + 1}` as 'hero-card-1');
    const hero = state.combat.soldiers.find(unit => unit.team === 'ally' && unit.hero === GUAN)!;
    assert.ok(hero, 'the card really recruits Guan Yu');
    for (let i = 0; i < 10800 && state.phase === 'running' && !heroUltimateReady(hero.heroUltimate, state.combat.elapsed); i++) state.advance(COMBAT_STEP);
    assert.ok(heroUltimateReady(hero.heroUltimate, state.combat.elapsed), 'cooldown completes in normal combat');
    assert.equal(state.combat.tornadoes.length, 0, 'full energy does not fire automatically');
    const heroPoint = battleLayout(view).toScreen(hero.x, hero.y - 38);
    game.press(heroPoint.x, heroPoint.y);
    assert.ok(hero.heroUltimate?.cast, 'tapping the ready hero starts the cast');
    for (let i = 0; i < 59; i++) state.advance(COMBAT_STEP);
    assert.equal(state.combat.tornadoes.length, 0);
    state.advance(COMBAT_STEP);
    assert.ok(hero.heroUltimate?.cast?.guan, 'the shared simulation starts the hero spin after 1 second');
    assert.equal(state.combat.tornadoes.length, 0, 'no detached tornado');
  });
}
