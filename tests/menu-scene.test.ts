import assert from 'node:assert/strict';
import test from 'node:test';
import { LORD_ATTACK_CELL, LORD_FRAME } from '../src/battle/catalog.ts';
import { heroAtlasRenderScale } from '../src/battle/hero-attack-atlas.ts';
import { MENU_LAP_SECONDS, MENU_LORD_MARK, MenuSceneClock, drawMenuScene, menuDialogue, menuLordIdlePose, menuScenePose } from '../src/app/menu-scene.ts';
import { menuSpeechLayout } from '../src/app/menu-speech.ts';
import { modeDockFrame } from '../src/app/mode-stage.ts';

test('Guan Yu chases and swings in both directions while Zhang Fei dodges and leads the return', () => {
  for (const [offset, east] of [[0, true], [MENU_LAP_SECONDS / 2, false]] as const) {
    const start = menuScenePose(offset + .1), run = menuScenePose(offset + 2.1);
    assert.equal(run.guan.east, east);
    assert.equal(run.zhang.east, east);
    assert.ok(Math.abs(run.guan.x - start.guan.x) > 150);
    assert.ok(east ? run.zhang.x > run.guan.x : run.zhang.x < run.guan.x);
    assert.equal(menuScenePose(offset + 2.99).guan.strike, 2);
    assert.ok(menuScenePose(offset + 3.23).zhang.lift > 15);
    const pass = menuScenePose(offset + 3.66);
    assert.equal(pass.zhang.east, !east);
    assert.ok(pass.zhang.y - pass.guan.y > 42, 'passing actors use separate lanes');
  }
});

test('chase paths stay on the road, below the stationary lord, and wrap without position jumps', () => {
  for (let time = 0; time < MENU_LAP_SECONDS; time += .013) {
    for (const actor of Object.values(menuScenePose(time))) {
      assert.ok(actor.x >= 235 && actor.x <= 653 && actor.y <= 1304 && actor.y >= MENU_LORD_MARK.y + 48);
    }
  }
  for (const t of [MENU_LAP_SECONDS / 2, MENU_LAP_SECONDS]) {
    const from = menuScenePose(t - .001), to = menuScenePose(t);
    for (const key of ['guan', 'zhang'] as const) assert.ok(Math.hypot(from[key].x - to[key].x, from[key].y - to[key].y) < .2);
  }
});

test('menu frame clock throttles animation, allows input redraws, and resumes without catching up', () => {
  const clock = new MenuSceneClock();
  assert.equal(clock.update(100, true), true);
  assert.equal(clock.update(115, false), false);
  assert.equal(clock.seconds, 0);
  assert.equal(clock.update(120, true), true);
  assert.ok(Math.abs(clock.seconds - .020) < 1e-6);
  assert.equal(clock.update(156, false), true);
  assert.ok(Math.abs(clock.seconds - .056) < 1e-6);
  clock.pause();
  clock.update(8200, false);
  assert.ok(Math.abs(clock.seconds - .056) < 1e-6);
});


test('lord alternates looking at the chase, sword poses and nods, with rest between them', () => {
  assert.deepEqual(menuLordIdlePose(1.2).cel, { facing: 'south-west', column: 0 });
  assert.deepEqual(menuLordIdlePose(3.05).cel, { facing: 'south', column: 1 });
  assert.ok(menuLordIdlePose(5.42).nod > 6);
  assert.deepEqual(menuLordIdlePose(7.95).cel, { facing: 'south', column: 3 });
  assert.deepEqual(menuLordIdlePose(10.52).cel, { facing: 'south-east', column: 0 });
  assert.deepEqual(menuLordIdlePose(22.4 + 3.05).cel, { facing: 'south', column: 1 });
  for (const time of [0, 1.9, 4.3, 6.2, 9.2, 11.7, 16.4, 21.1]) {
    assert.deepEqual(menuLordIdlePose(time, false), { lean: 0, nod: 0 });
  }
  for (const rest of [0, 1.9, 4.3, 6.2, 9.2, 11.7]) {
    assert.equal(menuLordIdlePose(rest).nod, 0);
    assert.equal(menuLordIdlePose(rest).cel, undefined);
  }
});

test('all gestures reuse registered atlas cels at the new 115 percent size and same foot anchor', () => {
  const lord = {} as CanvasImageSource, lordPoses = {} as CanvasImageSource;
  const drawn: { image: CanvasImageSource; args: number[] }[] = [];
  const anchors: number[][] = [];
  const ctx = new Proxy({
    globalAlpha: 1,
    drawImage: (image: CanvasImageSource, ...args: number[]) => drawn.push({ image, args }),
    translate: (...args: number[]) => anchors.push(args),
  }, { get: (target, key) => Reflect.get(target, key) ?? (() => {}) }) as unknown as CanvasRenderingContext2D;
  const view = { width: 360, height: 800, dpr: 1 };
  const draw = (seconds: number, moving = true) => drawMenuScene(ctx, view, { lord, lordPoses }, seconds, moving);
  draw(0);
  draw(1.2);
  draw(3.05);
  draw(7.95);
  draw(10.52);
  draw(3.05, false);
  drawMenuScene(ctx, view, { lord }, 3.05, true);
  draw(5.42);
  assert.deepEqual(drawn.map(({image}) => image), [lord, lordPoses, lordPoses, lordPoses, lordPoses, lord, lord, lord, lord]);
  const destination = drawn[0].args;
  assert.deepEqual(destination.slice(2), [LORD_FRAME.w * (.48 * 1.15), LORD_FRAME.h * (.48 * 1.15)]);
  const { w, h } = LORD_ATTACK_CELL;
  for (const [index, column, row] of [[1, 0, 5], [2, 1, 4], [3, 3, 4], [4, 0, 3]]) {
    assert.deepEqual(drawn[index].args, [column * w, row * h, w, h, ...destination]);
  }
  assert.ok(Math.abs(drawn[7].args[5] + drawn[7].args[7] - destination[1] - destination[3]) < 1e-9);
  assert.ok(drawn[8].args[5] > destination[1], 'only the head moves downward in the nod');
  assert.deepEqual(anchors[1], [MENU_LORD_MARK.x, MENU_LORD_MARK.y + (231 - LORD_FRAME.footY) * .48]);
  for (let i = 3; i < anchors.length; i += 2) assert.deepEqual(anchors[i], anchors[1]);
});


test('idle banter follows the gestures and skips a full exchange when the lord interrupts', () => {
  const line = (time: number) => {
    const cue = menuDialogue(time);
    return cue && [cue.speaker, cue.text];
  };
  assert.deepEqual(line(1.4), ['lord', '你们两个别打了！']);
  assert.deepEqual(line(2.85), ['guan', '看打！']);
  assert.deepEqual(line(3.32), ['zhang', '我闪！']);
  assert.ok(menuScenePose(3.32).zhang.lift > 15);
  assert.equal(line(3.16), undefined, 'leave a short pause between speakers');
  assert.deepEqual(line(10.96), ['lord', '点到为止！']);
  assert.equal(line(11.83), undefined, 'the overlapping chase exchange was skipped as a pair');
  assert.deepEqual(line(13.6), ['lord', '杀！！！！！']);
  assert.equal(menuLordIdlePose(13.6).cel?.column, 1);
  assert.notEqual(line(15.4)?.[1], '看打！', 'later chases vary the lines');
  assert.equal(line(22.4), undefined);
  assert.deepEqual(line(23.8), ['lord', '你们两个别打了！']);
});

test('white speech bubbles measure and clamp at the screen edges on a short view', () => {
  const view = { width: 320, height: 568, dpr: 1, insets: { top: 24, left: 8, right: 4, bottom: 15 } };
  for (const edge of [16, 302]) {
    const head = { x: edge, y: 395 };
    const bubble = menuSpeechLayout(view, head, 156, 14, edge < 30 ? -.28 : .28);
    assert.ok(bubble.x >= view.insets.left && bubble.x + bubble.w <= view.width - view.insets.right);
    assert.ok(bubble.y + bubble.h + 6 < head.y && head.y < modeDockFrame(view).y);
    assert.ok(bubble.tipX >= bubble.x && bubble.tipX <= bubble.x + bubble.w);
  }
});

test('the active speaker alone gets a bubble, and reduced motion and missing actors suppress it', () => {
  const sprite = {} as CanvasImageSource;
  const spoken: string[] = [];
  const ctx = new Proxy({
    globalAlpha: 1,
    fillText: (line: string) => spoken.push(line),
    measureText: (line: string) => ({ width: 14 * line.length }),
  }, { get: (target, key) => Reflect.get(target, key) ?? (() => {}) }) as unknown as CanvasRenderingContext2D;
  const view = { width: 360, height: 800, dpr: 1 };
  const cast = { lord: sprite, lordPoses: sprite, guan: sprite, zhang: sprite };
  for (const seconds of [1.4, 2.85, 3.32, 13.6]) drawMenuScene(ctx, view, cast, seconds, true);
  assert.deepEqual(spoken, ['你们两个别打了！', '看打！', '我闪！', '杀！！！！！']);
  drawMenuScene(ctx, view, cast, 13.6, false);
  drawMenuScene(ctx, view, { guan: sprite, zhang: sprite }, 13.6, true);
  drawMenuScene(ctx, view, { lord: sprite, zhang: sprite }, 3.32, true);
  assert.equal(spoken.length, 4);
});


test('Chase sprites are enlarged equally in both axes, without moving their road marks', () => {
  const sprite = {} as CanvasImageSource;
  const scales: number[][] = [], anchors: number[][] = [];
  const ctx = new Proxy({
    globalAlpha: 1,
    scale: (...args: number[]) => scales.push(args),
    translate: (...args: number[]) => anchors.push(args),
  }, { get: (target, key) => Reflect.get(target, key) ?? (() => {}) }) as unknown as CanvasRenderingContext2D;
  const view = { width: 360, height: 800, dpr: 1 };
  const atlas = { guan: sprite, zhang: sprite };
  drawMenuScene(ctx, view, atlas, 0, false);
  for (const [n, who] of (['guan', 'zhang'] as const).entries()) {
    const scale = heroAtlasRenderScale(who === 'guan' ? 'hero-guan-yu' : 'hero-zhang-fei') * .69 * 1.15;
    assert.deepEqual(scales[n + 1], [scale, scale]);
    const mark = menuScenePose(1.05)[who];
    assert.deepEqual(anchors[1 + n * 2], [mark.x, mark.y]);
  }
});
