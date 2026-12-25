import { SCIENTIST_RESCUE } from '../story/scientist-rescue.ts';
import type { ScientistRescue } from '../story/scientist-rescue.ts';
import type { Art } from './art.ts';
import { drawHeroSummon } from './hero-summon-fx.ts';
import { clamp } from './layout.ts';
import type { Pos } from './combat/model.ts';

const R = SCIENTIST_RESCUE;
const WISP = { width: 112, height: 80, pivotX: 82 } as const;
const smooth = (n: number) => { const p = clamp(n, 0, 1); return p * p * (3 - 2 * p); };

export function lordRescueWeight(age: number) {
  return smooth((age - R.charge) / (R.launch - R.charge)) * (1 - smooth((age - R.launch) / .52));
}

export function drawScientistRescue(ctx: CanvasRenderingContext2D, art: Art, scene: ScientistRescue, source: Pos, time: number) {
  const age = time - scene.at, image = art.scientistRescueWisp;
  if (age < R.charge || age >= R.standing) return;
  const target = { x: scene.x, y: scene.y - 65 };
  if (image && age < R.contact) {
    const progress = clamp((age - R.launch) / (R.contact - R.launch), 0, 1);
    const reserve = smooth((age - R.charge) / (R.launch - R.charge));
    const x = source.x + (target.x - source.x) * progress + Math.sin(progress * Math.PI) * 49;
    const y = source.y + (target.y - source.y) * progress;
    const vx = target.x - source.x + Math.cos(progress * Math.PI) * Math.PI * 49;
    const vy = target.y - source.y;
    const scale = age < R.launch ? .26 + .45 * reserve : .71 + .15 * Math.sin(progress * Math.PI);
    const f = Math.floor((age - R.charge) * 16) % 4;
    ctx.save();
    ctx.globalAlpha = age < R.launch ? .3 + .7 * reserve : 1;
    ctx.translate(x, y); ctx.rotate(Math.atan2(vy, vx));
    ctx.drawImage(image, f * WISP.width, 0, WISP.width, WISP.height,
      -WISP.pivotX * scale, -WISP.height * scale / 2, WISP.width * scale, WISP.height * scale);
    ctx.restore();
  } else if (age >= R.contact) {
    drawHeroSummon(ctx, art, scene, age - R.contact);
  }
}
