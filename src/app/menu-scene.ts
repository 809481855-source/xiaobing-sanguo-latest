import { LORD_ATTACK_CELL, LORD_FRAME } from '../battle/catalog.ts';
import { HERO_ATTACK_CELL, HERO_ATTACK_DIRECTIONS, heroAtlasRenderScale } from '../battle/hero-attack-atlas.ts';
import type { HeroAttackFacing } from '../battle/hero-attack-atlas.ts';
import { modeSceneFrame } from './mode-stage.ts';
import { drawMenuSpeech } from './menu-speech.ts';
import { drawAtlasCell } from '../battle/trimmed-atlas.ts';
import type { AtlasImage } from '../battle/trimmed-atlas.ts';
import type { Viewport } from '../battle/layout.ts';

export type MenuSceneArt = { lord?: CanvasImageSource; lordPoses?: CanvasImageSource; guan?: AtlasImage; zhang?: AtlasImage };
export const MENU_LAP_SECONDS = 8.4;
export const MENU_LORD_MARK = { x: 444, y: 1184 } as const;
const HALF_LAP = MENU_LAP_SECONDS / 2;
const ROAD_CENTER = 442;
const MENU_ACTOR_SCALE = 1.15;
type ActorId = 'guan' | 'zhang';
type Pose = { x: number; y: number; east: boolean; stride: number; lift: number; lean: number; strike?: number };

// Artwork coordinates. At each end Zhang Fei hops into the foreground lane, passes Guan Yu,
// and takes the lead again. The path ends at the exact mirrored start mark (no wrap/teleport).
const BLOCKING = [
  // time, Guan x/y, Zhang x/y
  [0,    246, 1275, 334, 1300],
  [.58,  271, 1276, 363, 1302],
  [1.63, 376, 1278, 471, 1300],
  [2.65, 506, 1276, 600, 1290],
  [2.96, 550, 1273, 644, 1290],
  [3.25, 558, 1255, 649, 1293],
  [3.50, 581, 1235, 634, 1291],
  [3.85, 625, 1246, 587, 1296],
  [4.2,  638, 1275, 550, 1300],
] as const;

const mix = (a: number, b: number, f: number) => a + (b - a) * f;
const unit = (v: number) => Math.min(1, Math.max(0, v));
const hop = (t: number, start: number, span: number) => Math.sin(Math.PI * unit((t - start) / span));

export function menuScenePose(seconds: number): Record<ActorId, Pose> {
  const loop = ((seconds % MENU_LAP_SECONDS) + MENU_LAP_SECONDS) % MENU_LAP_SECONDS;
  const outbound = loop < HALF_LAP, t = outbound ? loop : loop - HALF_LAP;
  const index = BLOCKING.findIndex(mark => mark[0] > t);
  const [a, b] = [BLOCKING[index - 1], BLOCKING[index]];
  const f = (t - a[0]) / (b[0] - a[0]);
  const roadX = (x: number) => outbound ? x : 2 * ROAD_CENTER - x;
  const facing = (turn: number) => outbound === (t < turn);
  const effort = unit((t - .55) / .65) * unit((HALF_LAP - t) / .42);
  const walkHz = 2.3;
  const runBoost = (15 - walkHz * HALF_LAP) / (HALF_LAP - .55);
  const step = (t * walkHz + Math.max(0, t - .55) * runBoost) * Math.PI * 2;
  const guanTurn = 4.04, zhangTurn = 3.22;
  const swing = t >= 2.74 && t < 3.37 ? t < 2.94 ? 1 : t < 3.12 ? 2 : 3 : undefined;
  return {
    guan: { x: roadX(mix(a[1], b[1], f)), y: mix(a[2], b[2], f), east: facing(guanTurn),
      stride: Math.sin(step) * mix(.42, 1, effort), lift: Math.abs(Math.cos(step)) * mix(1.1, 2.9, effort),
      lean: mix(.026, .10, effort) * (t >= 2.74 && t < 3.42 ? .24 : 1), strike: swing },
    zhang: { x: roadX(mix(a[3], b[3], f)), y: mix(a[4], b[4], f), east: facing(zhangTurn),
      stride: Math.sin(step + 1.4) * mix(.50, 1, effort),
      lift: Math.abs(Math.cos(step + 1.4)) * mix(1.1, 3.2, effort) + 17 * hop(t, 3.02, .43),
      lean: mix(.025, .12, effort) },
  };
}

const LORD_IDLE_LOOP = 22.4;
const LORD_SOLE_Y = 231;
const LORD_HEAD_CUT = 137;
const LORD_BASE_SCALE = .48;
const LORD_BEATS = [
  [.80, 'watch', .96], [2.66, 'raise', 1.13], [5.10, 'nod', .67], [7.48, 'inspect', 1.20],
  [10.12, 'watch', .88], [13.08, 'raise', 1.02], [15.91, 'inspect', 1.09], [18.48, 'watch', 1.19], [20.72, 'nod', .73],
] as const;
// Speech cues use the same beats as the gestures but can have a longer reading hold.
const LORD_LINES = [
  [LORD_BEATS[0][0] + .16, 1.34, '你们两个别打了！', -.28],
  [LORD_BEATS[2][0] + .12, 1.22, '当心别撞到机器！', .25],
  [LORD_BEATS[4][0] + .16, 1.03, '点到为止！', .26],
  [LORD_BEATS[5][0] + .16, 1.02, '杀！！！！！', .24],
  [LORD_BEATS[7][0] + .16, 1.38, '怎么又跑回来了？', .26],
] as const;
const CHASE_LINES = [
  ['看打！', '我闪！'], ['三弟，站住！', '二哥，追我呀！'],
  ['接我一招！', '嘿，没打着！'], ['还跑？', '来呀来呀！'],
] as const;
const CHASE_SPEECH = { call: 2.43, callLength: .72, dodge: 3.17, dodgeLength: .87 };

type SceneLine = { speaker: 'lord' | ActorId; text: string; opacity: number; bias: number };

export function menuDialogue(seconds: number): SceneLine | undefined {
  const lordCycle = Math.floor(seconds / LORD_IDLE_LOOP) * LORD_IDLE_LOOP;
  const fade = (start: number, length: number) => Math.min(unit((seconds - start) / .09), unit((start + length - seconds) / .14));
  for (const [beat, length, text, bias] of LORD_LINES) {
    const start = lordCycle + beat;
    const opacity = fade(start, length);
    if (opacity > 0) return { speaker: 'lord', text, opacity, bias };
  }
  const half = Math.floor(seconds / HALF_LAP), lapStart = half * HALF_LAP;
  if (half % 3 === 1) return;
  const { call, callLength, dodge, dodgeLength } = CHASE_SPEECH;
  const from = lapStart + call, to = lapStart + dodge + dodgeLength;
  if (seconds <= from || seconds >= to) return;
  // Let each call-and-response finish; skip the pair rather than cutting one line off.
  for (let cycle = Math.floor(from / LORD_IDLE_LOOP) * LORD_IDLE_LOOP; cycle < to; cycle += LORD_IDLE_LOOP) {
    if (LORD_LINES.some(([beat, length]) => cycle + beat < to && cycle + beat + length > from)) return;
  }
  const [challenge, escape] = CHASE_LINES[half % CHASE_LINES.length];
  const direction = half % 2 ? -1 : 1;
  const callOpacity = fade(from, callLength), dodgeOpacity = fade(lapStart + dodge, dodgeLength);
  // Put the call ahead of the chase so it doesn't hide the lord behind Guan Yu.
  if (callOpacity > 0) return { speaker: 'guan', text: challenge, opacity: callOpacity, bias: .43 * direction };
  if (dodgeOpacity > 0) return { speaker: 'zhang', text: escape, opacity: dodgeOpacity, bias: .17 * direction };
}

type LordIdlePose = {
  lean: number; nod: number;
  cel?: { facing: HeroAttackFacing; column: number };
};
const ease = (p: number) => { const t = unit(p); return t * t * (3 - 2 * t); };

export function menuLordIdlePose(seconds: number, moving = true): LordIdlePose {
  if (!moving) return { lean: 0, nod: 0 };
  const t = seconds % LORD_IDLE_LOOP;
  const breath = Math.sin(t / 2.8 * Math.PI * 2) * .015;
  for (const [start, action, duration] of LORD_BEATS) {
    const age = t - start;
    if (age < 0) break;
    if (age >= duration) continue;
    const emphasis = ease(age / .25) * ease((duration - age) / .28);
    const showCel = age >= .14 && age < duration - .15;
    switch (action) {
      case 'watch': {
        // Pick a side from Zhang Fei at the start of the glance so it won't flip midway.
        const zhang = menuScenePose(seconds - age + .20).zhang;
        const right = Math.abs(zhang.x - MENU_LORD_MARK.x) < 12 ? zhang.east : zhang.x > MENU_LORD_MARK.x;
        return { lean: breath + emphasis * (right ? .058 : -.058), nod: 0,
          cel: showCel ? { facing: right ? 'south-east' : 'south-west', column: 0 } : undefined };
      }
      case 'raise':
        return { lean: breath - emphasis * .035 + hop(age, 0, .17) * .022, nod: 0,
          cel: showCel ? { facing: 'south', column: 1 } : undefined };
      case 'inspect':
        return { lean: breath + emphasis * .049, nod: 0,
          cel: showCel ? { facing: 'south', column: 3 } : undefined };
      case 'nod':
        return { lean: breath + emphasis * .025, nod: 7 * hop(age, .04, duration - .08) };
    }
  }
  return { lean: breath, nod: 0 };
}

/** This clock is independent from combat and never catches up after a hidden tab or mode switch. */
export class MenuSceneClock {
  seconds = 0;
  private lastDraw?: number;

  pause() { this.lastDraw = undefined; }

  update(time: number, forced: boolean) {
    if (this.lastDraw !== undefined && time >= this.lastDraw) {
      const elapsed = time - this.lastDraw;
      if (!forced && elapsed < 1000 / 30 - 1) return false;
      // Each actor owns its own loop, so their cues need not coincide.
      this.seconds += Math.min(.10, elapsed / 1000);
    }
    this.lastDraw = time;
    return true;
  }
}

// Menu-only paper-puppet gait: rigid boot cut-outs from the exact directional artwork.
// [ready cell, cut y, left edge, boot split, right edge]. No battle pose is modified or mirrored.
const BOOTS = {
  guan: { east: [1, 137, 111, 133, 159], west: [0, 139, 122, 142, 154] },
  zhang: { east: [0, 138, 122, 138, 155], west: [0, 136, 118, 139, 161] },
} as const;

function shadow(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, opacity: number) {
  ctx.save();
  ctx.globalAlpha *= opacity;
  ctx.fillStyle = '#734421';
  ctx.beginPath(); ctx.ellipse(x, y, width, height, 0, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function drawHero(ctx: CanvasRenderingContext2D, id: ActorId, hero: AtlasImage, pose: Pose, moving: boolean) {
  const direction = pose.east ? 'east' : 'west';
  const [ready, cut, left, split, right] = BOOTS[id][direction];
  const { w, h, footX, footY } = HERO_ATTACK_CELL;
  const scale = heroAtlasRenderScale(id === 'guan' ? 'hero-guan-yu' : 'hero-zhang-fei') * .69 * MENU_ACTOR_SCALE;
  const row = HERO_ATTACK_DIRECTIONS.indexOf(direction) * h;
  const col = (moving ? pose.strike ?? ready : 0) * w;
  const blit = () => drawAtlasCell(ctx, hero, col, row, w, h, 0, 0, w, h);
  const sign = pose.east ? 1 : -1;
  shadow(ctx, pose.x, pose.y, 20 * MENU_ACTOR_SCALE, 5 * MENU_ACTOR_SCALE, .23 - pose.lift * .004);
  if (moving && pose.strike === undefined && Math.abs(pose.stride) > .70 && pose.lift < 9) {
    const alpha = (Math.abs(pose.stride) - .70) * .24;
    shadow(ctx, pose.x - sign * 26, pose.y - 1, 6, 2.8, alpha);
    shadow(ctx, pose.x - sign * 37, pose.y + 1, 3.5, 1.7, alpha * .72);
  }
  ctx.save();
  ctx.translate(pose.x, pose.y - (moving ? pose.lift : 0));
  if (moving) ctx.rotate(sign * pose.lean);
  ctx.scale(scale, scale);
  ctx.translate(-footX, -footY);
  if (!moving || pose.strike !== undefined) blit();
  else {
    const step = pose.stride * sign;
    const boot = (l: number, r: number, phase: number) => {
      const moveX = phase * 5, moveY = -Math.max(0, phase * sign) * 7;
      ctx.save();
      ctx.translate(moveX, moveY);
      ctx.beginPath(); ctx.rect(l, cut - 1, r - l, h - cut + 1); ctx.clip();
      blit(); ctx.restore();
    };
    boot(left, split, step); boot(split, right, -step);
    ctx.save(); ctx.beginPath();
    ctx.rect(0, 0, w, cut); ctx.rect(0, cut, left, h - cut); ctx.rect(right, cut, w - right, h - cut);
    ctx.clip(); blit(); ctx.restore();
  }
  ctx.restore();
}

function drawLord(ctx: CanvasRenderingContext2D, rest: CanvasImageSource, atlas: CanvasImageSource | undefined, time: number, moving: boolean) {
  const { x, y } = MENU_LORD_MARK, scale = LORD_BASE_SCALE * MENU_ACTOR_SCALE;
  const { w, h, footX, footY } = LORD_FRAME;
  const pose = menuLordIdlePose(time, moving);
  const dx = -footX * scale, dy = -LORD_SOLE_Y * scale;
  const groundY = y + (LORD_SOLE_Y - footY) * LORD_BASE_SCALE;
  shadow(ctx, x, groundY, 28 * MENU_ACTOR_SCALE, 6 * MENU_ACTOR_SCALE, .25);
  ctx.save();
  ctx.translate(x, groundY);
  ctx.rotate(pose.lean);
  if (atlas && pose.cel) {
    // Reuse the ready and held-sword artwork only; the release cel and battle logic aren't involved.
    const cell = LORD_ATTACK_CELL, row = HERO_ATTACK_DIRECTIONS.indexOf(pose.cel.facing);
    ctx.drawImage(atlas, pose.cel.column * cell.w, row * cell.h, cell.w, cell.h, dx, dy, w * scale, h * scale);
  } else if (pose.nod > .05) {
    // Drop the head/hat together over the collar for the nod; keep shoes exactly on their mark.
    const cut = LORD_HEAD_CUT;
    ctx.drawImage(rest, 0, cut, w, h - cut, dx, dy + cut * scale, w * scale, (h - cut) * scale);
    ctx.drawImage(rest, 0, 0, w, cut, dx, dy + pose.nod * scale, w * scale, cut * scale);
  } else {
    ctx.drawImage(rest, dx, dy, w * scale, h * scale);
  }
  ctx.restore();
}

export function drawMenuScene(ctx: CanvasRenderingContext2D, view: Viewport, art: MenuSceneArt, time: number, moving: boolean) {
  const frame = modeSceneFrame(view);
  const chaseMoving = moving && !!art.guan && !!art.zhang;
  const poses = menuScenePose(chaseMoving ? time : 1.05);
  ctx.save();
  ctx.translate(frame.x, frame.y); ctx.scale(frame.scale, frame.scale);
  if (art.lord) drawLord(ctx, art.lord, art.lordPoses, time, moving);
  const order = poses.guan.y <= poses.zhang.y ? ['guan', 'zhang'] as const : ['zhang', 'guan'] as const;
  for (const id of order) {
    const atlas = art[id];
    if (atlas) drawHero(ctx, id, atlas, poses[id], chaseMoving);
  }
  ctx.restore();
  if (!moving) return;
  const line = menuDialogue(time);
  if (!line || !art[line.speaker] || (line.speaker !== 'lord' && !chaseMoving)) return;
  const who = line.speaker;
  const head = who === 'lord' ? { x: MENU_LORD_MARK.x, y: MENU_LORD_MARK.y - 98 * MENU_ACTOR_SCALE } : {
    x: poses[who].x, y: poses[who].y - poses[who].lift - (who === 'guan' ? 85 : 93) * MENU_ACTOR_SCALE,
  };
  drawMenuSpeech(ctx, view, { x: frame.x + head.x * frame.scale, y: frame.y + head.y * frame.scale },
    line.text, frame.scale, line.opacity, line.bias);
}
