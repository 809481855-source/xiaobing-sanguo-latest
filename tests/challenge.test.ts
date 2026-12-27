import assert from 'node:assert/strict';
import test from 'node:test';
import { ALLY_CART_BASE, BATTLE_TIME_LIMIT, COMBAT_STEP, HERO_STATS } from '../src/battle/combat/config.ts';
import { HERO_SKILL_COOLDOWNS } from '../src/battle/combat/hero-skill-timing.ts';
import { COMMANDERS, createBattleFormation, PLAYER_DEPLOYMENT } from '../src/battle/combat/formation.ts';
import { CombatSimulation } from '../src/battle/combat/simulation.ts';
import { BattleGame } from '../src/battle/game.ts';
import { battleLayout, contains } from '../src/battle/layout.ts';
import type { Control, ScreenPhase } from '../src/battle/layout.ts';
import { ChallengeCombat } from '../src/challenge/combat.ts';
import { PASS, TOTAL_ENEMIES } from '../src/challenge/config.ts';
import { challengeLayout, drawChallengeHud } from '../src/challenge/hud.ts';
import { HUD_SPRITES } from '../src/battle/art.ts';
import type { Art } from '../src/battle/art.ts';
import { ChallengeState } from '../src/challenge/state.ts';

function seeded(seed = 1) {
  return () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 2 ** 32;
}
const advanceUntil = (state: ChallengeState, end: () => boolean, timeout = 160) => {
  while (!end() && !state.combat.result && state.elapsed < timeout) state.advance(.25);
  assert.ok(end(), 'condition not reached before settlement or timeout');
};

test('challenge has only an allied cart; reinforcements enter from below and wave batches from above', () => {
  const state = new ChallengeState(seeded());
  assert.deepEqual(Object.keys(state.combat.carts), ['ally']);
  const enemies = () => state.combat.soldiers.filter(unit => unit.team === 'enemy');
  const recruits = () => state.combat.soldiers.filter(unit => unit.team === 'ally' && !unit.hero);
  state.action('start');
  advanceUntil(state, () => recruits().length > 0);
  assert.ok(recruits().every(unit => unit.y > 1600 && unit.entry));
  assert.equal(enemies().length, 0);
  advanceUntil(state, () => state.combat.waveNumber === 1);
  assert.ok(enemies().every(unit => unit.y < 0 && unit.entry && !unit.hero));
  const first = PASS.waves[0].batches[0].length;
  assert.equal(enemies().length, first);
  assert.equal(state.combat.wavesReleased, 0);
  advanceUntil(state, () => enemies().length > first);
  assert.equal(state.combat.waveNumber, 1);
  assert.equal(enemies().length, first + PASS.waves[0].batches[1].length);

  advanceUntil(state, () => state.combat.wavesReleased === 1);
  const previous = new Set(enemies().filter(unit => unit.hp).map(unit => unit.id));
  const lastOfWave = state.combat.lastArrivalAt!;
  advanceUntil(state, () => state.combat.waveNumber === 2);
  assert.ok(enemies().some(unit => unit.hp > 0 && previous.has(unit.id)), 'the next wave overlaps the previous one');
  assert.ok(Math.abs(state.combat.lastArrivalAt! - lastOfWave - PASS.waves[0].interval) < 1e-8);
});

test('both modes use the same allied cart, commander, reinforcement routes and five timed summons', () => {
  const formation = createBattleFormation(seeded());
  const versus = new CombatSimulation(formation, seeded(3));
  const lineup = formation.soldiers.filter(unit => unit.team === 'ally');
  const challenge = new ChallengeCombat(lineup, seeded(3));
  assert.deepEqual(challenge.carts.ally, versus.carts.ally);
  assert.equal(challenge.commanders!.ally.stats, versus.commanders!.ally.stats);
  assert.equal(challenge.commanders!.enemy, undefined);
  const generals = (combat: CombatSimulation | ChallengeCombat) => combat.soldiers
    .filter(unit => unit.team === 'ally' && unit.hero)
    .map(({ id, x, y, hero, maxHp, enteredAt }) => ({ id, x, y, hero, maxHp, enteredAt }));
  let checkedRecruits = false;
  for (let tick = 0; tick < 60 * 9; tick++) {
    challenge.step(); versus.step();
    assert.deepEqual(generals(challenge), generals(versus));
    if (!checkedRecruits && challenge.elapsed + 1e-8 >= COMMANDERS.ally.firstWaveAt) {
      checkedRecruits = true;
      const recruits = (combat: CombatSimulation | ChallengeCombat) => combat.soldiers.filter(unit => unit.team === 'ally' && !unit.hero);
      assert.equal(recruits(challenge).length, COMMANDERS.ally.wave.length);
      assert.deepEqual(recruits(challenge), recruits(versus));
    }
  }
  assert.equal(checkedRecruits, true);
  assert.equal(generals(challenge).length, 5);
  for (const [index, general] of generals(challenge).entries()) {
    assert.ok(Math.abs(general.enteredAt! - (PLAYER_DEPLOYMENT.deploymentTime + index * PLAYER_DEPLOYMENT.generalInterval)) < 1e-8);
  }
});

test('both modes retain long hero barrages when the target is inside the challenge defense lines', () => {
  const lineup = [{ id: 'hero', team: 'ally', hero: 'hero-guan-yu', troop: 'lancer', x: 360, y: 800 }] as const;
  const target = { id: 'target', team: 'enemy', hero: 'hero-zhang-fei', troop: 'guard', x: 360, y: 700, maxHp: 1000 } as const;
  class CloseChallenge extends ChallengeCombat {
    addTarget() { return this.roster.spawnRecruit({ team: 'enemy', troop: 'guard', x: target.x, y: target.y, maxHp: target.maxHp }, 0, undefined, { moveSpeed: 0 }); }
  }
  const challenge = new CloseChallenge(lineup, seeded());
  challenge.addTarget();
  const versus = new CombatSimulation({ ...createBattleFormation(seeded()), soldiers: [...lineup, target], command: undefined }, seeded());
  for (const combat of [versus, challenge]) {
    const launches: number[] = [];
    for (let i = 0; i < 180; i++) {
      combat.step();
      // The second slash belongs to the same cast, not to a new cooldown cycle.
      const shot = combat.projectiles.find(projectile => projectile.team === 'ally' &&
        projectile.heroWave?.jadeStage === 'big' && projectile.launchedAt === combat.elapsed);
      if (shot) {
        assert.equal(shot.kind, 'wave');
        launches.push(combat.elapsed);
      }
    }
    assert.ok(launches.length >= 3);
    const minimumCycle = HERO_STATS.lancer.windup + HERO_SKILL_COOLDOWNS['hero-guan-yu'];
    for (let i = 1; i < launches.length; i++) {
      assert.ok(launches[i] - launches[i - 1] + 1e-8 >= minimumCycle);
      assert.ok(launches[i] - launches[i - 1] < minimumCycle + .20);
    }
    assert.ok(combat.impacts.some(hit => hit.team === 'ally' && hit.kind === 'wave' && hit.style === 'jade'));
  }
});

test('automatic deployment and commander orders freeze on pause and reset to the first summon', () => {
  const state = new ChallengeState(seeded());
  state.action('start');
  assert.equal(state.action('slot-1'), false);
  advanceUntil(state, () => state.combat.soldiers.some(unit => unit.hero));
  const general = state.combat.soldiers.find(unit => unit.hero)!;
  const cart = state.combat.carts.ally;
  cart.hp -= 10;
  state.action('pause');
  const elapsed = state.elapsed;
  state.advance(10);
  assert.equal(state.elapsed, elapsed);
  assert.equal(state.combat.soldiers.filter(unit => unit.hero).length, 1);
  state.action('resume');
  assert.equal(cart.hp, cart.maxHp - 10);
  advanceUntil(state, () => state.combat.commanders?.ally.lord?.heal !== undefined);
  assert.equal(cart.hp, cart.maxHp);
  assert.equal(general.hp, general.maxHp);
  state.action('pause');
  state.action('reset');
  assert.equal(state.phase, 'ready');
  assert.equal(state.elapsed, 0);
  assert.equal(state.combat.soldiers.length, 0);
  state.action('start');
  advanceUntil(state, () => state.combat.soldiers.some(unit => unit.hero));
  assert.equal(state.combat.soldiers.find(unit => unit.hero)?.id, general.id);
});

test('clearing all waves with the cart intact wins, while a breached cart loses and retry restores it', () => {
  const defended = new ChallengeState(seeded());
  defended.action('start');
  let peak = 0;
  advanceUntil(defended, () => {
    peak = Math.max(peak, defended.combat.spawnedEnemies - defended.combat.defeatedEnemies);
    return defended.combat.allEnemiesReleased;
  });
  assert.equal(defended.phase, 'running', 'releasing the last batch is not victory');
  assert.ok(peak > Math.max(...PASS.waves.flatMap(wave => wave.batches.map(batch => batch.length))));
  assert.ok(peak <= PASS.maxEnemies, 'overlapping batches do not exceed the live cap');
  assert.equal(defended.combat.spawnedEnemies, TOTAL_ENEMIES, 'the cap delays spawns but does not drop enemies');
  assert.equal(defended.combat.waveNumber, PASS.waves.length);
  advanceUntil(defended, () => defended.phase === 'won', BATTLE_TIME_LIMIT);
  assert.equal(defended.combat.defeatedEnemies, TOTAL_ENEMIES);
  assert.ok(defended.combat.carts.ally.hp > 0);
  const breached = new ChallengeState(seeded());
  class Breach extends ChallengeCombat {
    placeRaider() {
      const { x, y } = this.carts.ally;
      this.carts.ally.hp = 5;
      this.commanders!.ally.lord!.nextHealAt = Infinity;
      this.carts.ally.cannon!.readyAt = Infinity;
      this.roster.spawnRecruit({ team: 'enemy', troop: 'guard', x, y: y - 90 }, 0);
    }
  }
  const breach = new Breach([], seeded()); // The cart has no deployed defender in the breach fixture.
  breach.placeRaider();
  breached.combat = breach;
  breached.action('start');
  advanceUntil(breached, () => breached.phase === 'lost');
  assert.equal(breached.combat.carts.ally.hp, 0);
  assert.ok(breached.combat.impacts.some(hit => hit.team === 'enemy' && hit.targetId === 'cart-ally' && hit.damage === 5));
  assert.ok(breached.combat.carts.ally.debris.length > 0);
  assert.equal(breached.combat.allEnemiesReleased, false);
  breached.action('retry');
  assert.equal(breached.phase, 'running');
  assert.equal(breached.combat.carts.ally.hp, ALLY_CART_BASE.maxHp);
  assert.equal(breached.combat.waveNumber, 0);
  assert.equal(breached.elapsed, 0);
});

test('mode navigation gates actions and carries no challenge deployment into versus', async () => {
  let controls: Control[] = [];
  let phase: ScreenPhase = 'login';
  const noop = () => {};
  const game = new BattleGame({
    surface: { width: 0, height: 0 }, context: {} as CanvasRenderingContext2D,
    manualBattleStart: true, requestFrame: noop, loadImage: async () => ({} as CanvasImageSource),
    onControls(next, screenPhase) { controls = next; phase = screenPhase; },
  });
  game.resize({ width: 390, height: 844, dpr: 1 });
  await game.load();
  await game.preloadBattle();
  const tap = (action: Control['action']) => {
    const ctl = controls.find(control => control.action === action);
    assert.ok(ctl);
    game.press(ctl.rect.x + ctl.rect.w / 2, ctl.rect.y + ctl.rect.h / 2);
  };
  game.act('mode-challenge');
  assert.equal(phase, 'login');
  tap('enter');
  assert.equal(phase, 'menu');
  assert.deepEqual(controls.map(ctl => ctl.action), ['mode-versus', 'mode-challenge', 'mode-story', 'mode-heroes']);
  tap('mode-challenge');
  tap('start');
  assert.deepEqual(controls.map(ctl => ctl.action), ['pause', 'upgrade-lord', 'refresh-heroes', 'toggle-auto-battle']);
  game.act('slot-1');
  assert.deepEqual(controls.map(ctl => ctl.action), ['pause', 'upgrade-lord', 'refresh-heroes', 'toggle-auto-battle']);
  tap('refresh-heroes');
  tap('hero-card-1');
  game.setVisible(false);
  assert.equal(phase, 'paused');
  assert.equal(controls.some(ctl => ctl.action.startsWith('slot-')), false);
  game.setVisible(true);
  tap('back-modes');
  tap('mode-versus');
  await game.preloadBattle();
  assert.deepEqual(controls.map(ctl => ctl.action), ['start', 'back-modes']);
  game.act('arrange');
  assert.equal(phase, 'ready');
  tap('back-modes');
  tap('mode-challenge');
  await game.preloadBattle();
  tap('start');
  assert.equal(controls.find(ctl => ctl.action === 'pause')?.disabled, undefined);
  assert.ok(controls.find(ctl => ctl.action === 'upgrade-lord')?.disabled);
  assert.equal(controls.find(ctl => ctl.action === 'refresh-heroes')?.disabled, false);
});

test('challenge controls stay inside safe areas and do not overlap on short and tall screens', () => {
  const bounds = (r: Control['rect'], view: { width: number; height: number }) =>
    r.x >= 4 && r.x + r.w <= view.width - 4 && r.y >= 29 && r.y + r.h <= view.height - 22;
  for (const [width, height] of [[280, 510], [390, 844], [720, 1680]]) {
    const view = { width, height, dpr: 1, insets: { top: 29, left: 4, right: 4, bottom: 22 },
      capsule: { x: width - 96, y: 29, w: 88, h: 32 } };
    const state = new ChallengeState(seeded());
    for (const action of [undefined, 'start', 'pause'] as const) {
      if (action) state.action(action);
      const field = battleLayout(view);
      const { controls, hp } = challengeLayout(view, state, field);
      assert.deepEqual(hp, field.ally);
      for (const [i, { rect: r }] of controls.entries()) {
        assert.ok(bounds(r, view));
        assert.ok(!contains(view.capsule, { x: r.x + r.w / 2, y: r.y + r.h / 2 }));
        for (const { rect: other } of controls.slice(i + 1)) {
          assert.ok(r.x + r.w <= other.x || other.x + other.w <= r.x || r.y + r.h <= other.y || other.y + other.h <= r.y);
        }
      }
    }
  }
});

test('challenge flag follows the drawn progress edge from start to finish, including on narrow screens', () => {
  const state = new ChallengeState(seeded());
  state.action('start');
  const art = { hud: {
    'challenge-progress-base': { name: 'base' },
    'challenge-progress-fill': { name: 'fill' },
    'challenge-progress-marker': { name: 'flag' },
  } } as unknown as Art;
  const draws = new Map<string, number[]>();
  const labels: string[] = [];
  const track = HUD_SPRITES['challenge-progress-base'];
  const inset = HUD_SPRITES['challenge-progress-fill'].x - track.x;
  const ctx = new Proxy({
    createLinearGradient: () => ({ addColorStop() {} }),
    drawImage: (image: { name: string }, ...rect: number[]) => { draws.set(image.name, rect); },
    strokeText: (label: string) => labels.push(label),
  }, { get: (target, key) => key in target ? Reflect.get(target, key) : () => {} }) as unknown as CanvasRenderingContext2D;
  for (const view of [
    { width: 720, height: 1600, dpr: 1, insets: { left: 0, right: 0, top: 0, bottom: 0 } },
    { width: 320, height: 820, dpr: 2, insets: { left: 24, right: 19, top: 29, bottom: 16 } },
  ]) {
    const stops = [0, Math.ceil(TOTAL_ENEMIES / 10), Math.floor(TOTAL_ENEMIES / 2), TOTAL_ENEMIES, TOTAL_ENEMIES + 1];
    let previous = -Infinity;
    for (const count of stops) {
      draws.clear();
      labels.length = 0;
      state.combat.defeatedEnemies = count;
      drawChallengeHud(ctx, art, view, state);
      const [baseX, , baseW] = draws.get('base')!;
      const [flagX, , flagW] = draws.get('flag')!;
      const anchor = flagX + flagW / 2;
      const fill = draws.get('fill');
      if (fill) assert.ok(Math.abs(anchor - (fill[0] + fill[2])) < 1e-8);
      assert.ok(anchor >= previous);
      previous = anchor;
      assert.ok(flagX >= view.insets.left - 1e-8 && flagX + flagW <= view.width - view.insets.right + 1e-8);
      const progress = Math.min(1, count / TOTAL_ENEMIES);
      assert.ok(Math.abs(anchor - (baseX + (inset + (track.w - 2 * inset) * progress) * baseW / track.w)) < 1e-8);
      assert.ok(labels.includes(Math.floor(progress * 100) + '%'));
      assert.equal(draws.has('fill'), count > 0);
    }
  }
});

test('versus and challenge paint the allied cart, name, health bar and all five pads at the same screen positions', async () => {
  const queued: ((time: number) => void)[] = [];
  const images: { file: string; rect: number[] }[] = [];
  const names: { pass: string; x: number; y: number; color: string | CanvasGradient | CanvasPattern }[] = [];
  type Transform = { x: number; y: number; sx: number; sy: number };
  let transform: Transform = { x: 0, y: 0, sx: 1, sy: 1 };
  const stack: Transform[] = [];
  const ctx = new Proxy({
    save: () => { stack.push({ ...transform }); },
    restore: () => { transform = stack.pop()!; },
    setTransform: (sx: number, _b: number, _c: number, sy: number, x: number, y: number) => { transform = { x, y, sx, sy }; },
    translate: (x: number, y: number) => { transform.x += x * transform.sx; transform.y += y * transform.sy; },
    scale: (x: number, y: number) => { transform.sx *= x; transform.sy *= y; },
    drawImage: (image: { path: string }, ...args: number[]) => {
      const [x, y, w, h] = args.slice(-4);
      const { x: tx, y: ty, sx, sy } = transform;
      const file = image.path.split('/').at(-1)!;
      images.push({ file, rect: [tx + x * sx, ty + y * sy, w * sx, h * sy] });
    },
    strokeText(label: string, x: number, y: number) {
      if (label === '主公') names.push({ pass: 'stroke', x, y, color: ctx.strokeStyle });
    },
    fillText(label: string, x: number, y: number) {
      if (label === '主公') names.push({ pass: 'fill', x, y, color: ctx.fillStyle });
    },
    createLinearGradient: () => ({ addColorStop() {} }),
  }, { get: (target, key) => key in target ? Reflect.get(target, key) : () => {} }) as unknown as CanvasRenderingContext2D;
  const game = new BattleGame({ context: ctx, surface: { width: 0, height: 0 },
    manualBattleStart: true, requestFrame: callback => queued.push(callback), loadImage: async path => ({ path }) as unknown as CanvasImageSource,
  });
  const view = { width: 390, height: 844, dpr: 1 };
  game.resize(view);
  await game.load();
  await game.preloadBattle();
  const draw = () => {
    images.length = 0;
    queued.shift()!(0);
    return images.slice();
  };
  const allyCart = (draws: typeof images) => draws.filter(({ file }) => file.startsWith('cart-ally-') || file === 'cart-hp-ally-base.png');
  const slots = (draws: typeof images) => draws.filter(({ file }) => file === 'hero-slot.png');
  game.act('enter');
  game.act('mode-versus');
  const versus = draw();
  const versusName = names.splice(0);
  game.act('back-modes');
  game.act('mode-challenge');
  await game.preloadBattle();
  const challenge = draw();
  assert.ok(allyCart(versus).some(({ file }) => file === 'cart-ally-chassis.png'));
  assert.ok(allyCart(versus).some(({ file }) => file === 'cart-hp-ally-base.png'));
  assert.deepEqual(allyCart(challenge), allyCart(versus));
  const { ally: hp } = battleLayout(view);
  const x = hp.x + hp.w / 2, y = hp.y - 24 * hp.w / HUD_SPRITES['cart-hp-ally-base'].w;
  assert.deepEqual(versusName, [{ pass: 'stroke', x, y, color: '#000' }, { pass: 'fill', x, y, color: '#fff' }]);
  assert.deepEqual(names, versusName);
  assert.equal(slots(versus).length, 10);
  assert.deepEqual(slots(challenge), slots(versus).slice(0, 5));
  assert.ok(!challenge.some(({ file }) => file.startsWith('cart-enemy-')));
});
