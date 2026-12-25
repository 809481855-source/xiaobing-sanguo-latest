import assert from 'node:assert/strict';
import test from 'node:test';
import { BATTLE_BACKGROUNDS } from '../src/battle/background-catalog.ts';
import { BATTLE_TIME_LIMIT, COMBAT_STEP } from '../src/battle/combat/config.ts';
import { createBattleFormation } from '../src/battle/combat/formation.ts';
import { HERO_CARD_ACTIONS } from '../src/battle/combat/player-progression.ts';
import { CombatSimulation } from '../src/battle/combat/simulation.ts';
import { BattleGame } from '../src/battle/game.ts';
import type { Control, ScreenPhase } from '../src/battle/layout.ts';
import { ChallengeState } from '../src/challenge/state.ts';
import { BRAWLER_ART, PORTAL_ART, STORY_TERRAIN } from '../src/story/assets.ts';
import { BRAWLER_EPISODE, LAB_EPISODE, SCIENTIST, StoryState } from '../src/story/episode.ts';
import { portalPose, PORTAL_DURATION } from '../src/story/portal.ts';

const flush = () => new Promise<void>(resolve => setImmediate(resolve));
const seeded = (seed: number) => () => ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 2 ** 32);

function playChapter(state: StoryState) {
  assert.equal(state.action('start'), true);
  const { combat } = state;
  const p = combat.progression!;
  const stages: string[] = [];
  const troops = new Set<string>();
  const forms = new Set<number>();
  const hp: number[] = [];
  const activeElites = new Set<string>();
  const bossHits = [new Set<string>(), new Set<string>()];
  const { x, startY, centerY } = LAB_EPISODE.bossEntrance;
  let firstWalkY: number | undefined, lastWalkY: number | undefined;
  // Test watchdog, not an in-game time limit.
  for (let i = 0; i < 300 / COMBAT_STEP && state.phase === 'running'; i++) {
    const approach = combat.bossApproach;
    if (approach) {
      assert.equal(combat.boss, undefined);
      assert.equal(approach.x, x);
      assert.ok(approach.y >= (lastWalkY ?? startY) && approach.y < centerY);
      firstWalkY ??= approach.y;
      lastWalkY = approach.y;
    }
    if (combat.boss?.hp) {
      const cast = combat.boss.scientistCast;
      const expected = cast?.movedOut && !cast.movedHome ? cast.landing : { x, y: centerY };
      assert.deepEqual({ x: combat.boss.x, y: combat.boss.y }, expected, 'only an active teleport can move the living boss off center');
    }
    if (stages[stages.length - 1] !== combat.stage) stages.push(combat.stage);
    if (combat.boss && !forms.has(combat.boss.storyBossForm!)) {
      assert.equal(combat.result, undefined, 'neither the boss arrival nor the first form settles the fight');
      forms.add(combat.boss.storyBossForm!);
      hp.push(combat.boss.maxHp);
    }
    assert.ok(combat.soldiers.every(unit => unit.team === 'enemy' || !unit.elite));
    for (const unit of combat.soldiers) if (unit.team === 'enemy' && unit.hp) {
      if (combat.stage === 'soldiers') { assert.ok(!unit.storyBossForm && !unit.elite); troops.add(unit.id); }
      if (unit.elite) { assert.equal(combat.stage, 'elites'); activeElites.add(unit.id); }
    }
    if (p.cards.length) state.action(HERO_CARD_ACTIONS[Math.max(0, p.cards.findIndex(card => card.kind === 'recruit'))]);
    else if (p.emptySlot && p.coins >= 30) state.action('refresh-heroes');
    else if (p.canUpgrade && p.coins >= 50) state.action('upgrade-lord');
    else if (p.lordLevel === 5 && p.canRefresh && p.coins >= 30) state.action('refresh-heroes');
    state.advance(COMBAT_STEP);
    assert.ok(combat.impacts.every(hit => hit.kind !== 'sword'), 'story combat cannot deal removed lord-sword damage');
    const boss = combat.boss;
    if (boss?.storyBossForm) for (const hit of combat.impacts) {
      if (hit.targetId === boss.id && hit.team === 'ally') bossHits[boss.storyBossForm - 1].add(hit.kind);
    }
  }
  assert.ok(firstWalkY !== undefined && firstWalkY >= startY && firstWalkY <= startY + LAB_EPISODE.bossEntrance.moveSpeed * COMBAT_STEP);
  assert.ok(lastWalkY !== undefined && lastWalkY > centerY - 4);
  for (const hits of bossHits) for (const kind of ['shell', 'wave', 'melee', 'arrow']) {
    assert.ok(hits.has(kind), `both forms can be damaged by ${kind}`);
  }
  assert.equal(state.phase, 'won');
  assert.deepEqual(stages, ['soldiers', 'elites', 'arrival', 'form-one', 'transform', 'form-two', 'rescue']);
  assert.equal(troops.size, combat.totalEnemies);
  assert.equal(combat.defeatedEnemies, combat.objectiveCount);
  assert.equal(activeElites.size, LAB_EPISODE.elite.count);
  assert.deepEqual([...forms], [1, 2]);
  assert.deepEqual(hp, [LAB_EPISODE.firstForm.maxHp, LAB_EPISODE.secondForm.maxHp]);
}

test('chapter clears both forms through normal combat, heals, rolls once, and can reopen without duplicate unlocks', () => {
  const unlocks: typeof SCIENTIST[] = [];
  let rolls = 0;
  const state = new StoryState(LAB_EPISODE, unlocks, () => unlocks.push(SCIENTIST), seeded(2), () => { rolls++; return .01; });
  assert.equal(state.combat.progression?.coins, 30);
  assert.equal([1, 2, 3, 4, 5].filter(slot => state.combat.progression?.isSlotOpen(slot)).length, 1);
  assert.equal(state.combat.soldiers.length, 0);
  playChapter(state);
  assert.equal(state.outcome, 'recruited');
  for (let i = 0; i < 100; i++) state.advance(COMBAT_STEP);
  assert.equal(rolls, 1);
  assert.deepEqual(unlocks, [SCIENTIST]);
  assert.equal(state.action('retry'), true);
  assert.equal(state.outcome, undefined);
  assert.equal(state.combat.stage, 'soldiers');
  state.combat.result = 'won';
  state.advance(COMBAT_STEP);
  assert.equal(state.outcome, 'already-recruited');
  assert.equal(rolls, 1);
});

test('only story ignores the old three-minute cutoff; an unfinished chapter is still playable past it', () => {
  const late = { ...LAB_EPISODE, waves: { ...LAB_EPISODE.waves, firstWaveIn: BATTLE_TIME_LIMIT + 1 } };
  const state = new StoryState(late, [], () => assert.fail('no reward before boss'), seeded(1));
  assert.equal(state.combat.timeLimit, undefined);
  assert.equal(new ChallengeState(seeded(1), true).combat.timeLimit, BATTLE_TIME_LIMIT);
  const versus = new CombatSimulation(createBattleFormation(seeded(1), null, true), seeded(1));
  assert.equal(versus.timeLimit, BATTLE_TIME_LIMIT);
  state.action('start');
  for (let i = 0; i < (BATTLE_TIME_LIMIT + 2) * 4; i++) state.advance(.25);
  assert.ok(state.elapsed > BATTLE_TIME_LIMIT);
  assert.equal(state.phase, 'running');
  assert.equal(state.combat.timeLimitReached, false);
  assert.ok(state.combat.spawnedEnemies > 0);
  assert.equal(state.outcome, undefined);
});

test('healed without recruitment is distinct from losing; neither grants a hero', () => {
  let rolls = 0;
  const state = new StoryState(LAB_EPISODE, [], () => assert.fail('should not unlock'), seeded(4), () => { rolls++; return .99; });
  state.action('start');
  state.combat.carts.ally.hp = 0;
  state.advance(1);
  for (let i = 0; i < 60 && state.phase === 'running'; i++) state.advance(COMBAT_STEP);
  assert.equal(state.phase, 'lost');
  assert.equal(state.outcome, undefined);
  assert.equal(rolls, 0);
  assert.equal(state.action('reset'), true);
  state.action('start');
  state.combat.result = 'won';
  state.advance(COMBAT_STEP);
  assert.equal(state.outcome, 'healed');
  assert.equal(rolls, 1);
});

test('only an unlocked player can roll or deploy the scientist in all three modes', () => {
  const saw = (extra: boolean, mode: 'versus' | 'challenge' | 'story', team: 'ally' | 'enemy' = 'ally') => {
    for (let i = 0; i < 40; i++) {
      const bonus = extra ? [SCIENTIST] : [];
      const rng = seeded(10000 * i + 12);
      const combat = mode === 'versus' ? new CombatSimulation(createBattleFormation(rng, null, true, bonus), rng)
        : mode === 'challenge' ? new ChallengeState(rng, true, bonus).combat
        : new StoryState(LAB_EPISODE, bonus, () => {}, rng).combat;
      assert.ok(combat.actProgression(team, 'refresh-heroes'));
      const index = combat.progressions[team]!.cards.findIndex(card => card.hero === SCIENTIST);
      if (index !== -1) {
        assert.ok(combat.actProgression(team, HERO_CARD_ACTIONS[index]));
        assert.ok(combat.soldiers.some(unit => unit.hero === SCIENTIST && unit.team === team));
        return true;
      }
    }
    return false;
  };
  for (const mode of ['versus', 'challenge', 'story'] as const) {
    assert.equal(saw(false, mode), false);
    assert.equal(saw(true, mode), true);
  }
  assert.equal(saw(true, 'versus', 'enemy'), false);
});

function preview(load: (path: string) => Promise<CanvasImageSource>, manualBattleStart = true, progressiveArt = false, storyRandom = () => 0, heroSave?: import('../src/app/hero-collection.ts').HeroCollectionStorage) {
  const frames: ((t: number) => void)[] = [];
  const images: string[] = [];
  const scales: number[] = [];
  const fades: number[] = [];
  let phase: ScreenPhase = 'login', controls: Control[] = [];
  const noop = () => {};
  const ctx = new Proxy({} as Record<string, unknown>, { get: (target, key) => {
    if (key === 'drawImage') return (image: { path: string }) => images.push(image.path);
    if (key === 'scale') return (x: number) => scales.push(x);
    if (key === 'fillRect') return () => { if (target.fillStyle === '#102536') fades.push(Number(target.globalAlpha)); };
    if (key === 'createLinearGradient' || key === 'createRadialGradient') return () => ({ addColorStop: noop });
    if (key === 'measureText') return () => ({ width: 24 });
    return noop;
  } }) as CanvasRenderingContext2D;
  const game = new BattleGame({ context: ctx, surface: { width: 360, height: 800 }, manualBattleStart, progressiveArt, storyRandom, heroSave,
    loadImage: load, requestFrame: callback => frames.push(callback), onControls: (items, state) => { controls = items; phase = state; } });
  game.resize({ width: 360, height: 800, dpr: 1 });
  return { game, images, scales, fades, phase: () => phase, controls: () => controls, paint: (time: number) => frames.shift()?.(time) };
}
const fakeImage = (path: string) => ({ path, width: 720, height: 1600 }) as unknown as CanvasImageSource;

test('portal moves its lever, waits for both boss forms, and uses its dedicated terrain on battle and retry', async () => {
  const requested: string[] = [];
  let release!: () => void;
  const slow = new Promise<void>(resolve => { release = resolve; });
  const { game, phase, controls, images, paint } = preview(async path => {
    requested.push(path);
    if (path === PORTAL_ART.second) await slow;
    return fakeImage(path);
  });
  await game.load(); await game.preloadFirstBackground(); await game.preloadBattleArt();
  assert.ok(!requested.some(path => path.startsWith('assets/story/')));
  game.act('enter');
  assert.deepEqual(controls().map(ctl => ctl.action), ['mode-versus', 'mode-challenge', 'mode-story', 'mode-heroes']);
  game.act('mode-story'); await flush();
  assert.equal(phase(), 'portal');
  assert.equal(portalPose(0).rotation, 0);
  assert.equal(portalPose(.65).rotation, 0);
  assert.ok(portalPose(.96).rotation > 1);
  assert.equal(portalPose(PORTAL_DURATION).locked, true);
  for (let t = 0; t < 4200; t += 50) paint(t);
  assert.equal(phase(), 'portal', 'never open a battle on a missing boss texture');
  assert.equal(game['portal']!.departureStartedAt, undefined, 'do not fade to an unloaded battlefield');
  assert.ok(images.includes('assets/login/mode-background.png'), 'portal animates the actual menu artwork');
  assert.ok(!requested.includes(PORTAL_ART.machine) && !requested.includes(PORTAL_ART.lever), 'no duplicate machine textures needed');
  release(); await flush(); for (let t = 4300; t < 4700; t += 50) paint(t);
  assert.equal(phase(), 'ready');
  for (const path of [PORTAL_ART.blackHole, PORTAL_ART.crushCast, PORTAL_ART.crushWake, PORTAL_ART.crushBurst]) {
    assert.ok(requested.includes(path), 'story packs preload boss skills before battle');
  }
  const maps = new Set<string>(BATTLE_BACKGROUNDS.map(item => item.path));
  assert.ok(images.includes(STORY_TERRAIN.scientist));
  assert.ok(!images.some(path => maps.has(path)), 'the story battle never paints the shared terrain');
  assert.equal(requested.filter(path => maps.has(path)).length, 1);
  game.act('start'); game.act('pause'); game.act('reset'); game.act('start');
  assert.equal(phase(), 'running');
  assert.equal(requested.filter(path => maps.has(path)).length, 1);
});

test('portal load errors can be retried or closed without async navigation', async () => {
  let fail = true;
  const { game, phase, controls } = preview(async path => {
    if (path === PORTAL_ART.first && fail) { fail = false; throw Error('offline'); }
    return fakeImage(path);
  });
  await game.load();
  game.act('enter'); game.act('mode-story'); await flush();
  assert.equal(phase(), 'portal');
  assert.ok(controls().some(ctl => ctl.action === 'retry-portal'));
  game.act('retry-portal');
  assert.ok(!controls().some(ctl => ctl.action === 'retry-portal'));
  game.act('close-portal'); await flush();
  assert.equal(phase(), 'menu');
});

test('portal animates the menu artwork and reveals the selected chapter only after locking', async () => {
  const { drawPortal, portalControls } = await import('../src/story/portal.ts');
  const view = { width: 360, height: 800, dpr: 1 };
  const calls: string[] = [];
  const ctx = new Proxy({}, { get: (_, key) => {
    if (key === 'drawImage') return () => calls.push('image');
    if (key === 'fillText') return (value: string) => calls.push(value);
    return () => {};
  } }) as CanvasRenderingContext2D;
  const image = {} as CanvasImageSource;
  drawPortal(ctx, view, { episode: LAB_EPISODE, seconds: 1.1, failed: false }, image);
  assert.ok(calls.filter(c => c === 'image').length >= 3, 'machine, handle background and reel reuse the menu art');
  assert.ok(!calls.includes(LAB_EPISODE.title));
  assert.deepEqual(portalControls(view, false), [], 'faded menu has no invisible hit targets');
  calls.length = 0;
  drawPortal(ctx, view, { episode: LAB_EPISODE, seconds: 3.5, failed: false }, image);
  assert.ok(calls.includes(LAB_EPISODE.title));
  assert.deepEqual(portalControls(view, true).map(c => c.action), ['retry-portal', 'close-portal']);
});


test('portal camera pushes in smoothly by exactly 20 percent before the lever moves', async () => {
  const { portalCamera, portalPose } = await import('../src/story/portal.ts');
  assert.equal(portalCamera(0), 1);
  assert.equal(portalCamera(.65), 1.2);
  assert.equal(portalCamera(2), 1.2);
  assert.ok(portalCamera(.2) > 1 && portalCamera(.2) < portalCamera(.5));
  assert.equal(portalPose(.65).rotation, 0);
  assert.ok(portalPose(.8).rotation > 0);
});


test('normal story entry fades the menu, animates the actual background, then starts battle without a modal', async () => {
  const { game, images, scales, phase, controls, paint } = preview(async path => fakeImage(path), false);
  await game.load();
  game.act('enter');
  game.act('mode-story');
  await flush();
  assert.equal(phase(), 'portal');
  assert.deepEqual(controls(), [], 'the transition does not expose a popup or hidden buttons');
  for (let t = 0; t < 9000; t += 50) paint(t);
  assert.ok(images.includes('assets/login/mode-background.png'));
  assert.ok(!images.includes(PORTAL_ART.machine) && !images.includes(PORTAL_ART.lever));
  assert.ok(scales.some(scale => Math.abs(scale - 1.2) < 1e-9), 'the real screen uses the 20% camera push');
  assert.equal(phase(), 'running', 'the production default proceeds automatically into the story battle');
});


test('story handoff fades through the tunnel into the battlefield without advancing combat early', async () => {
  const { game, fades, phase, paint } = preview(async path => fakeImage(path), false);
  await game.load(); game.act('enter'); game.act('mode-story'); await flush();
  let now = 0;
  while (phase() !== 'intro' && now < 6000) { paint(now); now += 50; }
  assert.equal(phase(), 'intro');
  assert.ok(fades.some(alpha => alpha > 0 && alpha < 1), 'the locked portal fades out before the battlefield');
  assert.ok(game['portalHandoff']);
  assert.equal(game['activeState'].elapsed, 0);
  fades.length = 0; paint(now); now += 50;
  assert.ok(fades.some(alpha => alpha === 1), 'the first battlefield frame is covered by the same tunnel color');
  assert.equal(game['activeState'].elapsed, 0);
  for (let i = 0; i < 15; i++) { paint(now); now += 50; }
  assert.ok(fades.some(alpha => alpha > 0 && alpha < 1), 'the tunnel fades back to reveal the intro');
  assert.equal(game['portalHandoff'], undefined);
  assert.equal(game['activeState'].elapsed, 0, 'the intro does not change combat timing');
  while (phase() !== 'running' && now < 10000) { paint(now); now += 50; }
  assert.equal(phase(), 'running');
});

test('a fast story click waits for the actual menu background instead of playing an invisible transition', async () => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const { game, phase, paint } = preview(async path => {
    if (path === 'assets/login/mode-background.png') await gate;
    return fakeImage(path);
  }, false, true);
  await game.load(); game.act('enter'); game.act('mode-story'); await flush();
  for (let t = 0; t < 5000; t += 50) paint(t);
  assert.equal(phase(), 'portal');
  assert.equal(game['portal']!.seconds, 0, 'animation clock must wait for the actual image');
  release(); await flush(); await flush();
  for (let t = 5000; t < 14000; t += 50) paint(t);
  assert.equal(phase(), 'running');
});

test('story handoff uses a single faded tunnel color and restores the canvas state', async () => {
  const { drawPortalFade, portalHandoffOpacity, PORTAL_HANDOFF } = await import('../src/story/portal.ts');
  assert.equal(portalHandoffOpacity(0), 1);
  assert.equal(portalHandoffOpacity(PORTAL_HANDOFF), 0);
  assert.ok(Math.abs(portalHandoffOpacity(PORTAL_HANDOFF / 2) - .5) < 1e-8);
  let alpha = 1, fillStyle = ''; const stack: number[] = [], rects: unknown[][] = [];
  const ctx = new Proxy({}, { get: (_, key) => {
    if (key === 'save') return () => { stack.push(alpha); };
    if (key === 'restore') return () => { alpha = stack.pop() ?? 1; };
    if (key === 'fillRect') return (...rect: number[]) => { rects.push([alpha, fillStyle, ...rect]); };
    return () => {};
  }, set: (_, key, value) => { if (key === 'globalAlpha') alpha = Number(value); if (key === 'fillStyle') fillStyle = String(value); return true; } }) as unknown as CanvasRenderingContext2D;
  drawPortalFade(ctx, { width: 360, height: 800, dpr: 1 }, .5);
  assert.deepEqual(rects, [[.5, '#102536', 0, 0, 360, 800]]);
  assert.equal(alpha, 1);
});


test('backgrounding during departure freezes the transition and resumes without skipping it', async () => {
  const { game, phase, paint } = preview(async path => fakeImage(path), false);
  await game.load(); game.act('enter'); game.act('mode-story'); await flush();
  let time = 0;
  while (game['portal']?.departureStartedAt === undefined && time < 6000) { paint(time); time += 50; }
  assert.equal(phase(), 'portal');
  const before = game['portal']!.seconds;
  game.setVisible(false); paint(100000);
  assert.equal(game['portal']!.seconds, before);
  game.setVisible(true); paint(100100);
  assert.equal(game['portal']!.seconds, before, 'wall-clock time in the background is not counted');
  for (let t = 100150; t < 108000; t += 50) paint(t);
  assert.equal(phase(), 'running');
});

test('missing menu artwork fails safely and retry can complete the story transition', async () => {
  let fail = true;
  const { game, phase, controls, paint } = preview(async path => {
    if (path === 'assets/login/mode-background.png' && fail) throw Error('image unavailable');
    return fakeImage(path);
  }, false, true);
  await game.load(); game.act('enter'); game.act('mode-story'); await flush(); await flush();
  assert.equal(phase(), 'portal');
  assert.ok(controls().some(c => c.action === 'retry-portal'));
  fail = false; game.act('retry-portal'); await flush(); await flush();
  for (let t = 0; t < 10000; t += 50) paint(t);
  assert.equal(phase(), 'running');
});


test('chapter two waits for its own terrain and boss atlas; a missing map retries the same chapter', async () => {
  let fail = true, requestedChapter = 0;
  const requested: string[] = [];
  const { game, phase, paint, images, controls } = preview(async path => {
    requested.push(path);
    if (path === STORY_TERRAIN.brawler && fail) { fail = false; throw new Error('missing arena'); }
    return fakeImage(path);
  }, true, true, () => (++requestedChapter === 1 ? .99 : 0));
  await game.load();
  game.act('enter'); game.act('mode-story'); await flush();
  assert.ok(controls().some(c => c.action === 'retry-portal'));
  assert.equal(game['portal']?.episode, BRAWLER_EPISODE);
  game.act('retry-portal'); await flush();
  for (let t = 0; t < 4800; t += 50) paint(t);
  assert.equal(phase(), 'ready');
  assert.equal(game['story']?.episode, BRAWLER_EPISODE);
  assert.equal(requestedChapter, 1);
  assert.equal(requested.filter(path => path === STORY_TERRAIN.brawler).length, 2);
  assert.ok(!requested.includes(STORY_TERRAIN.scientist));
  for (const path of Object.values(BRAWLER_ART)) assert.ok(requested.includes(path), path);
  assert.ok(images.includes(STORY_TERRAIN.brawler));
  game.act('start'); game.act('pause'); game.act('reset'); game.act('start');
  assert.equal(phase(), 'running');
  assert.equal(game['story']?.episode, BRAWLER_EPISODE);
  assert.equal(requested.filter(path => path === STORY_TERRAIN.brawler).length, 2);
});


test('a completed portal visit unlocks direct replay, remembers it across restarts, and preserves random travel', async () => {
  let saved: import('../src/app/hero-collection.ts').HeroCollectionSave | undefined;
  const save = { load: () => saved, save: (data: typeof saved) => { saved = data; } };
  const launch = (rng: () => number) => preview(async path => fakeImage(path), true, false, rng, save);
  const first = launch(() => .99);
  await first.game.load();
  first.game.act('enter'); first.game.act('mode-story'); await flush();
  assert.equal(first.game['portal']!.episode.id, 'shattered-arena');
  assert.equal(saved, undefined, 'an unentered portal cannot unlock a revisit');
  for (let t = 0; t < 5200; t += 50) first.paint(t);
  assert.deepEqual(saved?.visitedStory, ['shattered-arena']);

  const restarted = launch(() => 0);
  await restarted.game.load();
  restarted.game.act('enter'); restarted.game.act('mode-story');
  assert.deepEqual(restarted.controls().map(c => c.action), ['story-random', 'story-visit:shattered-arena', 'close-portal']);
  restarted.game.act('story-visit:lost-laboratory');
  assert.ok(restarted.game['portal']?.revisits, 'unvisited chapters cannot be selected by a forged action');
  restarted.game.act('story-visit:shattered-arena'); await flush();
  for (let t = 0; t < 5200; t += 50) restarted.paint(t);
  assert.equal(restarted.game['story']?.episode, BRAWLER_EPISODE);
  assert.ok(restarted.images.includes(STORY_TERRAIN.brawler));
  assert.ok(!restarted.images.includes(STORY_TERRAIN.scientist));
});

test('the scientist goes from final defeat to the grounded doctor rescue before any recruit roll', () => {
  let rolls = 0;
  const state = new StoryState(LAB_EPISODE, [], () => {}, seeded(5), () => { rolls++; return 0; });
  state.action('start');
  const combat = state.combat;
  while (combat.deploying) combat.step();
  combat['spawnBoss'](2, combat.elapsed);
  combat.boss!.hp = 0;
  state.advance(COMBAT_STEP);
  assert.equal(state.phase, 'running');
  assert.equal(combat.bossRescue?.actor, 'scientist');
  assert.equal(combat.stage, 'rescue');
  assert.equal(rolls, 0);
  const freeze = state.debrisTime;
  assert.ok(state.action('pause'));
  state.advance(.25);
  assert.equal(state.debrisTime, freeze);
  assert.ok(state.action('resume'));
  for (let i = 0; i < 15; i++) state.advance(.25);
  assert.equal(state.phase, 'won');
  assert.equal(state.outcome, 'recruited');
  assert.equal(rolls, 1);
});
