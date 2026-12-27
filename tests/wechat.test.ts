import assert from 'node:assert/strict';
import test from 'node:test';
import { BATTLE_INTRO } from '../src/battle/battle-intro.ts';
import { NEW_RECRUIT_SOURCES, NEW_RECRUIT_WALK_SOURCES } from '../src/battle/new-recruits.ts';
import { runtimeAtlas } from '../src/battle/trimmed-atlas.ts';
import { BATTLE_BACKGROUNDS } from '../src/battle/background-catalog.ts';
import { CART_LAYERS, SPRITES } from '../src/battle/art.ts';
import { ELITE_ENEMY_IMAGES, RUNTIME_RESOURCES } from '../src/resources.ts';
import { battleLayout } from '../src/battle/layout.ts';
import type { Phase, Rect } from '../src/battle/layout.ts';
import { modeLayout } from '../src/app/modes.ts';
import { loginLayout } from '../src/battle/login-settings.ts';
import { BRAWLER_ART, PORTAL_ART, STORY_TERRAIN } from '../src/story/assets.ts';
import { portalControls } from '../src/story/portal.ts';
import { LAB_EPISODE } from '../src/story/episode.ts';
import { BATTLE_PACKAGE, BACKGROUND_PACKAGES, STORY_PACKAGE, wechatAssetPath } from '../src/platform/wechat-package.ts';

test('WeChat adapter creates the screen, loads local sprites, uses touch and pauses on hide', async () => {
  let width = 390;
  const height = 844;
  const calls: Record<string, Function> = {};
  const frames: ((t: number) => void)[] = [];
  const imagePaths: string[] = [];
  const packagedPaths: string[] = [];
  const loadRequests: { name: string; success: () => void; fail: (error: { errMsg: string }) => void }[] = [];
  const mapPaths = new Set<string>(BATTLE_BACKGROUNDS.map(({ path }) => path));
  const mapLoads: string[] = [];
  const storyLoads: string[] = [];
  const logicalPaths = new Map(RUNTIME_RESOURCES.map(({ path }) => [wechatAssetPath(path), path] as const));
  const logicalPath = (path: string) => logicalPaths.get(path) ?? path.replace(/^(battle-assets|story-assets|terrain-[a-z]+)\//, '');
  const drawnLabels: string[] = [];
  const drawnImages: string[] = [];
  const drawRects = new Map<string, Rect>();
  const noop = () => undefined;
  const hooks = (name: string) => (fn: Function) => { calls[name] = fn; };
  const runtimeContext = new Proxy({}, { get: (_, key) => {
    if (key === 'drawImage') return (image: { path: string }, ...args: number[]) => {
      const path = logicalPath(image.path);
      drawnImages.push(path);
      if (args.length === 4) {
        const [x, y, w, h] = args;
        drawRects.set(path, { x, y, w, h });
      }
    };
    if (key === 'fillText') return (label: string) => drawnLabels.push(label);
    if (key === 'createLinearGradient') return () => ({ addColorStop: noop });
    return noop;
  } });
  const surface = { width: 0, height: 0, getContext: () => runtimeContext };
  Object.assign(globalThis, {
    requestAnimationFrame(cb: (t: number) => void) { frames.push(cb); },
    wx: {
      createCanvas: () => surface,
      loadSubpackage: (options: (typeof loadRequests)[number]) => {
        if (options.name === BATTLE_PACKAGE) { loadRequests.push(options); options.success(); }
        else if (options.name === STORY_PACKAGE) { storyLoads.push(options.name); options.success(); }
        else { mapLoads.push(options.name); options.success(); }
      },
      createImage: () => ({ path: '', onload: noop, set src(path: string) { this.path = path; packagedPaths.push(path); imagePaths.push(logicalPath(path)); this.onload(); } }),
      getWindowInfo: () => ({ windowWidth: width, windowHeight: height, pixelRatio: 2 }),
      getMenuButtonBoundingClientRect: () => ({ left: width - 95, top: 26, right: width - 7, bottom: 58 }),
      onTouchStart: hooks('start'), onTouchEnd: hooks('end'), onTouchCancel: hooks('cancel'),
      onHide: hooks('hide'), onShow: hooks('show'), onWindowResize: hooks('resize'),
    },
  });
  await import('../src/platform/wechat.ts');
  await new Promise(resolve => setImmediate(resolve));
  const paint = (time = 0) => { while (frames.length > 1) frames.shift()!(time); frames.shift()?.(time); };
  paint();
  assert.deepEqual(loadRequests.map(({ name }) => name), [BATTLE_PACKAGE]);
  assert.equal(mapLoads.length, 1, 'the loading screen prepares only the first battle map');
  assert.ok(drawnLabels.some(label => label.startsWith('正在加载游戏资源')));
  assert.ok(drawnImages.includes('assets/login/login-screen.jpg'));
  assert.ok(drawnImages.includes('assets/login/login-start.png'));
  assert.ok(drawnImages.includes('assets/login/login-settings.png'));
  assert.ok(!drawnLabels.includes('开始游戏'), 'button text is preserved in the standalone PSD button artwork');
  assert.equal(imagePaths.filter(path => mapPaths.has(path)).length, 1);
  const enterRect = loginLayout({ width, height, dpr: 2 }).controls[0].rect;
  const enter = { changedTouches: [{ identifier: 3, clientX: enterRect.x + enterRect.w / 2, clientY: enterRect.y + enterRect.h / 2 }] };
  calls.start(enter); calls.end(enter);
  drawnLabels.length = 0; paint();
  assert.ok(drawnLabels.includes('对战模式') && drawnLabels.includes('闯关'));
  const view = () => ({ width, height, dpr: 2, capsule: { x: width - 95, y: 26, w: 88, h: 32 } });
  const touch = (r: Rect) => {
    const event = { changedTouches: [{ identifier: 3, clientX: r.x + r.w / 2, clientY: r.y + r.h / 2 }] };
    calls.start(event); calls.end(event);
  };
  touch(modeLayout(view())[0].rect);
  await new Promise(resolve => setImmediate(resolve));
  drawnImages.length = 0; paint();
  const firstMap = drawnImages.find(path => mapPaths.has(path))!;
  assert.ok(packagedPaths.includes(wechatAssetPath(firstMap)));
  const paintFresh = (time: number) => {
    drawnImages.length = drawnLabels.length = 0;
    drawRects.clear();
    paint(time);
  };
  const runEntrance = (start: number, versus: boolean, background: string) => {
    const sprites = (suffix: string) => drawnImages.some(path => path.endsWith(suffix));
    const hasTimer = () => drawnLabels.some(label => /^\d{2}:\d{2}$/.test(label));
    for (let offset = 100; offset <= 3700; offset += 100) {
      paintFresh(start + offset);
      if (!versus) assert.ok(!drawnImages.some(path => path.startsWith('assets/battle/vehicles/enemy/cart-enemy-')));
      if (offset < 3700) assert.deepEqual(drawnImages.filter(path => mapPaths.has(path)), [background]);
      if (offset === 100) {
        assert.ok(sprites('/cart-ally-chassis.png'));
        assert.equal(sprites('/cart-enemy-floor.png'), versus);
        assert.ok(!sprites('/cart-ally-lord-platform.png') && !sprites('/lord-player.png'));
        assert.ok(!sprites('/hero-slot.png'));
      }
      if (offset === 1100) assert.equal(drawnImages.filter(path => path.endsWith('/lord-player.png')).length, versus ? 2 : 1);
      if (offset === 3000) {
        for (const layer of ['base', 'icon', 'title']) assert.ok(sprites(`/battle-start-${layer}.png`));
      }
      if (offset / 1000 < BATTLE_INTRO.end) assert.ok(!hasTimer() && !sprites('/pause-button.png'));
      else {
        assert.ok(drawnLabels.includes('03:00') && sprites('/pause-button.png'));
        assert.ok(!sprites('/battle-start-title.png'));
      }
    }
    paintFresh(start + 3750);
    return start + 3750;
  };
  const versusStart = runEntrance(0, true, firstMap);
  assert.equal(surface.width, 780);
  assert.equal(mapLoads.length, 1);
  assert.ok(BACKGROUND_PACKAGES.some(name => name === mapLoads[0]));
  const shippedImages = RUNTIME_RESOURCES.filter(asset => asset.mime.startsWith('image/') &&
    asset.group !== 'story' && (asset.group !== 'battle-backgrounds' || asset.path === firstMap)).map(asset => asset.path);
  assert.deepEqual([...imagePaths].sort(), shippedImages.sort());
  for (const [, path] of ELITE_ENEMY_IMAGES) assert.ok(packagedPaths.includes(wechatAssetPath(path)));
  assert.ok(imagePaths.includes('assets/battle/items/coin.png'));
  assert.ok(imagePaths.includes('assets/battle/items/coin-drop.png'));
  for (const team of ['ally', 'enemy'] as const) {
    const layers = CART_LAYERS[team].map(({ sprite }) => `assets/battle/${SPRITES[sprite].file}`);
    assert.deepEqual(drawnImages.filter(path => path.startsWith(`assets/battle/vehicles/${team}/cart-${team}-`)), layers);
    assert.ok(!imagePaths.includes(`assets/battle/cart-${team}.png`));
  }
  assert.equal(drawnImages.filter(path => path === 'assets/battle/hud/battle-digits.png').length, 28);
  for (const team of ['ally', 'enemy']) assert.ok(drawnImages.includes(`assets/battle/hud/cart-hp-${team}-base.png`));
  assert.ok(!drawnLabels.includes('我方战车') && !drawnLabels.includes('敌方战车'));
  assert.ok(!drawnLabels.some(label => label.startsWith('我方主公') || label.startsWith('敌方主公')));
  assert.ok(imagePaths.every(path => !path.endsWith('/hero-reference.png')));
  assert.equal(drawnImages.filter(path => path.endsWith('/hud/hero-slot.png')).length, 10);
  assert.equal(drawnLabels.filter(label => label === '未解锁').length, 8);
  assert.ok(!drawnLabels.includes('5 位战将先行 · 主公持续招兵'));
  assert.ok(drawnLabels.includes('03:00'));
  assert.ok(!drawnLabels.includes('开始战斗') && !drawnLabels.includes('召唤战将'));
  assert.ok(drawnImages.includes('assets/battle/hud/upgrade-lord-button.png'));
  assert.ok(drawnImages.includes('assets/battle/hud/refresh-heroes-button.png'));
  assert.equal(drawnImages.filter(path => /\/battle\/(?:hero-|characters\/lord\/lord-)/.test(path)).length, 4);
  assert.ok(drawnImages.includes('assets/battle/characters/lord/lord-player-north.png'));
  assert.equal(drawnImages.filter(path => path === 'assets/battle/characters/lord/lord-player.png').length, 1);

  const tap = (phase: Phase, index = 0) => touch(battleLayout(view()).controls(phase, undefined, false)[index].rect);
  const isHeroSprite = (path: string) => path.startsWith('assets/battle/hero-') || path.startsWith('assets/battle/atlases/hero-attacks-');
  const recruitFirst = (time: number) => {
    assert.ok(drawnLabels.includes('30/30'));
    assert.ok(!drawnImages.some(isHeroSprite));
    touch(drawRects.get('assets/battle/hud/refresh-heroes-button.png')!);
    paintFresh(time);
    const cards = drawnImages.filter(path => /progression-card-(green|blue|purple|orange)\.png$/.test(path));
    assert.equal(cards.length, 3);
    assert.equal(drawnLabels.filter(label => label === '招募 · 1级').length, 3);
    touch(drawRects.get(cards[0])!);
    paintFresh(time);
    assert.ok(!drawnImages.includes('assets/battle/hud/progression-card-shade.png'));
    assert.ok(drawnImages.some(isHeroSprite));
  };
  recruitFirst(versusStart);
  for (const time of [250, 500, 750]) paint(versusStart + time);
  paintFresh(versusStart + 950);
  assert.ok(!drawnLabels.includes('召唤小兵 +6'));
  const recruitSources = [...NEW_RECRUIT_SOURCES, ...NEW_RECRUIT_WALK_SOURCES];
  const pathsFor = (prefix: string) => new Set(recruitSources.filter(([key]) => key.startsWith(prefix)).map(([, path]) => runtimeAtlas(path)));
  const cavalryPaths = pathsFor('troop5');
  const rangedPaths = new Set([...pathsFor('troop2'), ...pathsFor('troop4')]);
  const newTroops = () => drawnImages.filter(path => path.startsWith('assets/battle/recruit-atlases/'));
  let versusTime = 1200;
  for (; versusTime <= 12000; versusTime += 250) {
    paint(versusStart + versusTime);
    if (newTroops().some(path => cavalryPaths.has(path))) break;
  }
  assert.ok(newTroops().some(path => cavalryPaths.has(path)), 'new cavalry is drawn');
  drawnImages.length = 0;
  for (versusTime += 250; versusTime <= 30000; versusTime += 250) {
    paint(versusStart + versusTime);
    if (newTroops().some(path => rangedPaths.has(path))) break;
  }
  assert.ok(newTroops().some(path => cavalryPaths.has(path)), 'new cavalry remains visible');
  assert.ok(newTroops().some(path => rangedPaths.has(path)), 'new ranged recruit is drawn');
  assert.ok(!drawnLabels.includes('主公军令'));
  assert.ok(!drawnLabels.some(label => /^第\d+波$/.test(label)));
  assert.ok(drawnImages.includes('assets/battle/hud/pause-button.png'));
  const afterVersus = versusStart + versusTime;
  tap('running');
  paintFresh(afterVersus);
  assert.ok(drawnLabels.includes('战斗暂停'));
  tap('paused');
  paint(afterVersus);
  calls.hide();
  paintFresh(afterVersus);
  assert.ok(drawnLabels.includes('战斗暂停'));
  calls.show();
  tap('paused', 1);
  paintFresh(afterVersus);
  assert.ok(drawnLabels.includes('开始战斗'));
  for (let i = 1; i <= 5; i++) assert.equal(drawnLabels.filter(label => label === `${i}`).length, i === 3 ? 2 : 0);

  assert.ok(!drawnLabels.includes('调整阵容'));
  assert.ok(!drawnImages.some(isHeroSprite));
  width = 360;
  calls.resize();
  paint(afterVersus);
  assert.equal(surface.width, 720);

  tap('ready', 1);
  touch(modeLayout(view())[1].rect);
  await new Promise(resolve => setImmediate(resolve));
  paintFresh(afterVersus + 100);
  const secondMap = drawnImages.find(path => mapPaths.has(path))!;
  assert.notEqual(secondMap, firstMap);
  assert.equal(mapLoads.length, 2);
  const challengeStart = runEntrance(afterVersus + 100, false, secondMap);
  assert.ok(drawnLabels.includes('03:00'));
  assert.ok(!drawnLabels.includes('开始守卫'));
  assert.ok(drawnImages.includes('assets/battle/characters/lord/lord-player-north.png'));
  assert.ok(drawnImages.includes('assets/battle/vehicles/ally/cart-ally-chassis.png'));
  assert.ok(!drawnImages.includes('assets/battle/hud/cart-hp-enemy-base.png'));
  assert.equal(drawnImages.filter(path => path.endsWith('/hud/hero-slot.png')).length, 5);
  recruitFirst(challengeStart);
  for (let time = 250; time <= 8750; time += 250) paintFresh(challengeStart + time);
  assert.equal(drawnImages.filter(isHeroSprite).length, 1);
  assert.ok(drawnImages.includes('assets/battle/hud/challenge-wave.png'));
  assert.ok(drawnImages.includes('assets/battle/hud/challenge-progress-base.png'));
  assert.ok(drawnImages.includes('assets/battle/hud/challenge-progress-marker.png'));
  assert.ok(drawnLabels.some(label => /^\d+%$/.test(label)));
  assert.ok(drawnImages.includes('assets/battle/hud/upgrade-lord-button.png'));
  assert.ok(drawnImages.includes('assets/battle/hud/refresh-heroes-button.png'));
  assert.ok(!drawnImages.includes('assets/battle/characters/lord/lord-player.png'));
  calls.hide();
  paintFresh(challengeStart + 8850);
  assert.ok(drawnLabels.includes('闯关暂停'));
  assert.ok(!drawnImages.includes('assets/battle/characters/lord/lord-player.png'));
  assert.deepEqual(storyLoads, []);
  calls.show();
  const panel = battleLayout(view()).panel;
  touch({ x: panel.x + 17, y: panel.y + 178, w: panel.w - 34, h: 48 });
  const storyRandom = Math.random;
  try { Math.random = () => 0; touch(modeLayout(view())[2].rect); }
  finally { Math.random = storyRandom; }
  await new Promise(resolve => setImmediate(resolve));
  for (let dt = 8900; dt <= 17000; dt += 50) paintFresh(challengeStart + dt);
  assert.deepEqual(storyLoads, [STORY_PACKAGE]);
  for (const path of Object.values(PORTAL_ART)) {
    if (path === PORTAL_ART.machine || path === PORTAL_ART.lever) continue; // Menu artwork is animated in place.
    assert.ok(packagedPaths.includes(wechatAssetPath(path)));
  }
  assert.ok(drawnLabels.includes('失落实验室'));
  assert.ok(drawnLabels.includes('30/30'));
  assert.ok(drawnImages.includes(STORY_TERRAIN.scientist));
  assert.equal(mapLoads.length, 2, 'story does not advance the shared battlefield rotation');
  calls.hide(); calls.show();
  touch({ x: panel.x + 17, y: panel.y + 178, w: panel.w - 34, h: 48 });
  touch(modeLayout(view())[2].rect);
  const randomTravel = portalControls(view(), false, [LAB_EPISODE]).find(control => control.action === 'story-random')!;
  try { Math.random = () => .5; touch(randomTravel.rect); }
  finally { Math.random = storyRandom; }
  await new Promise(resolve => setImmediate(resolve));
  let brawlerBattleDrawn = false;
  const diagnostics = new Set<string>();
  for (let dt = 17050; dt <= 32000; dt += 50) {
    paintFresh(challengeStart + dt);
    if (drawnImages.includes(STORY_TERRAIN.brawler) || drawnLabels.includes('崩裂斗场')) diagnostics.add(drawnLabels.join(' / '));
    brawlerBattleDrawn ||= drawnLabels.includes('崩裂斗场') && drawnLabels.includes('30/30') && drawnImages.includes(STORY_TERRAIN.brawler);
  }
  assert.deepEqual(storyLoads, [STORY_PACKAGE]);
  assert.ok(brawlerBattleDrawn, JSON.stringify([...diagnostics].slice(0, 20)));
  for (const path of Object.values(BRAWLER_ART)) assert.ok(packagedPaths.includes(wechatAssetPath(path)), path);
});
