import type { demonLubuEntrancePose } from '../story/demon-lubu-entrance.ts';
import { DEMON_LUBU_SKILLS } from '../story/demon-lubu-skills.ts';
import type { DemonHorse, DemonLubuSkills } from '../story/demon-lubu-skills.ts';
import type { Art } from './art.ts';
import type { Impact } from './combat/model.ts';

// Topmost substantial alpha pixel in each 512px source cel. Keep the strike apex planted.
const SLAM_FAN_TOP = [55,52,43,40,31,26,26,25,28,28,28,28,26,27,32,35] as const;
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const dimensions = (image: CanvasImageSource) => image as unknown as { width: number; height: number };
function cell(ctx: CanvasRenderingContext2D, image: CanvasImageSource, columns: number, rows: number, index: number,
  x: number, y: number, width: number, height: number) {
  const d = dimensions(image), w = d.width / columns, h = d.height / rows;
  if (!(w > 0 && h > 0)) return;
  ctx.drawImage(image, (index % columns) * w, Math.floor(index / columns) * h, w, h, x, y, width, height);
}

/** Existing cels only: land exactly on the actual hit; reverse the summon to return to idle. */
export function demonLubuSlamFrame(age: number) {
  const impact = DEMON_LUBU_SKILLS.slam.impactDelay;
  return age < .18 ? 0 : age < impact ? 1 : age < impact + .2 ? 2 : 3;
}
export function demonLubuSummonFrame(age: number) {
  const release = DEMON_LUBU_SKILLS.horses.releaseDelay;
  if (age < release) return clamp(Math.floor(Math.max(0, age) / release * 16), 0, 15);
  const recovery = age - release - .18;
  return recovery <= 0 ? 15 : clamp(15 - Math.floor(recovery / .85 * 16), 0, 15);
}

/** Provisional body frames; the atlas itself is not considered approved animation. */
export function drawDemonLubu(ctx: CanvasRenderingContext2D, art: Art, skills: DemonLubuSkills | undefined,
  x: number, footY: number, time: number) {
  const images = art.demonLubu, cast = skills?.cast;
  if (!images?.idle) return;
  let image = images.idle, columns = 1, rows = 1, index = 0, width = 176, height = 235;
  if (cast && time >= cast.at) {
    const age = time - cast.at;
    if (cast.kind === 'slam' && images.slam) {
      image = images.slam; columns = 4; index = demonLubuSlamFrame(age);
      const jump = Math.min(1, Math.max(0, age / DEMON_LUBU_SKILLS.slam.impactDelay));
      footY -= 4 * 80 * jump * (1 - jump);
    } else if (cast.kind === 'roar' && images.roarA && images.roarB) {
      const frame = Math.min(31, Math.floor(age / DEMON_LUBU_SKILLS.roar.duration * 32));
      image = frame < 16 ? images.roarA : images.roarB; columns = rows = 4; index = frame % 16;
      width = height = 220;
    } else if (cast.kind === 'horses' && images.summonA) {
      image = images.summonA; columns = rows = 4;
      index = demonLubuSummonFrame(age); width = height = 220;
    }
  }
  cell(ctx, image, columns, rows, index, x - width / 2, footY - height * .85, width, height);
}

/** The dedicated HD rift and idle art are visual only and have no collision. */
export function drawDemonLubuEntrance(ctx: CanvasRenderingContext2D, art: Art,
  pose: NonNullable<ReturnType<typeof demonLubuEntrancePose>>) {
  const images = art.demonLubu;
  if (!images?.idle) return;
  const rift = images.entranceRift;
  if (rift && pose.open > .001) {
    ctx.save(); ctx.translate(pose.x, pose.y - 150);
    ctx.scale(pose.open, 1);
    // A full-size opening is wider and taller than the boss silhouette.
    ctx.drawImage(rift, -165, -260, 330, 520);
    ctx.restore();
  }
  if (pose.bodyAlpha > 0) {
    ctx.save(); ctx.globalAlpha *= pose.bodyAlpha;
    ctx.translate(pose.x, pose.bodyY); ctx.scale(pose.bodyScale, pose.bodyScale);
    if (images.summonA && pose.flourishAlpha > 0) {
      ctx.save(); ctx.globalAlpha *= pose.flourishAlpha;
      cell(ctx, images.summonA, 4, 4, pose.flourishFrame, -110, -198, 220, 220);
      ctx.restore();
      ctx.globalAlpha *= 1 - pose.flourishAlpha;
    }
    drawDemonLubu(ctx, art, undefined, 0, 0, pose.age);
    ctx.restore();
  }
}

/** Effects only interpret cast time and horse coordinates; they never decide damage. */
export function drawDemonLubuEffects(ctx: CanvasRenderingContext2D, art: Art, skills: DemonLubuSkills, time: number, includeHorses = true) {
  const cast = skills.cast, images = art.demonLubu;
  if (!images) return;
  // Reuse the existing impact atlas at both ends; this is visual only.
  const teleport = skills.teleport, teleportImage = images.impactFx;
  const teleportAge = teleport ? time - teleport.at : -1;
  if (teleport && teleportImage && teleportAge >= 0 && teleportAge < DEMON_LUBU_SKILLS.retreatEffectTime) {
    const frame = clamp(Math.floor(teleportAge / DEMON_LUBU_SKILLS.retreatEffectTime * 16), 0, 15);
    for (const point of [teleport.from, teleport.to])
      cell(ctx, teleportImage, 4, 4, frame, point.x - 80, point.y - 120, 160, 160);
  }
  if (cast?.kind === 'slam' && images.slamFx) {
    const rule = DEMON_LUBU_SKILLS.slam;
    const sinceImpact = time - cast.at - rule.impactDelay;
    if (sinceImpact >= -rule.vfxLead && sinceImpact < rule.vfxAfter) {
      // Frames 0-7 grow from the fixed apex; frame 8 is the damage instant.
      const frame = sinceImpact < 0 ? clamp(Math.floor((sinceImpact + rule.vfxLead) / rule.vfxLead * 8), 0, 7)
        : clamp(8 + Math.floor(sinceImpact / rule.vfxAfter * 8), 8, 15);
      const origin = cast.landing ?? cast.origin;
      ctx.save(); ctx.translate(origin.x, origin.y);
      // The sheet points down; rotate it only when the locked strike points elsewhere.
      ctx.rotate(Math.atan2(cast.dir.y, cast.dir.x) - Math.PI / 2);
      cell(ctx, images.slamFx, 4, 4, frame, -rule.range, -SLAM_FAN_TOP[frame] / 512 * 300, rule.range * 2, 300);
      ctx.restore();
    }
  } else if (cast?.kind === 'roar' && cast.applied && images.roarFx) {
    const age = time - cast.at - DEMON_LUBU_SKILLS.roar.impactDelay;
    if (age >= 0 && age < .5) {
      const frame = clamp(Math.floor(age / .5 * 16), 0, 15);
      ctx.save(); ctx.translate(cast.origin.x, cast.origin.y);
      cell(ctx, images.roarFx, 4, 4, frame, -800, -1200, 1600, 2400);
      ctx.restore();
    }
  }
  if (includeHorses) for (const horse of skills.horses) drawDemonLubuHorse(ctx, art, horse, time);
}

/** Each horse is separately depth-sorted at its actual ground position. */
export function drawDemonLubuHorse(ctx: CanvasRenderingContext2D, art: Art, horse: DemonHorse, time: number) {
  const image = art.demonLubu?.ghostHorse;
  if (!image) return;
  const x = horse.origin.x + horse.dir.x * horse.previous, y = horse.origin.y + horse.dir.y * horse.previous;
  const frame = Math.floor(Math.max(0, time - horse.at) * 10) % 16;
  ctx.save(); ctx.translate(x, y);
  // Screen-space gallop stays upright while its ground path follows the real direction.
  if (horse.dir.x < 0) ctx.scale(-1, 1);
  cell(ctx, image, 4, 4, frame, -78, -78, 156, 156); ctx.restore();
}

/** Draw only after applyDamage has confirmed an actual contact, never on a miss. */
export function drawDemonLubuImpact(ctx: CanvasRenderingContext2D, art: Art, hit: Impact, time: number) {
  const image = art.demonLubu?.impactFx, age = time - hit.at;
  if (!image || !hit.demonLubuImpact || age < 0 || age >= .36) return;
  const frame = clamp(Math.floor(age / .36 * 16), 0, 15);
  const size = hit.target === 'cart' ? 150 : 86;
  const y = hit.y - (hit.target === 'cart' ? 65 : 24);
  cell(ctx, image, 4, 4, frame, hit.x - size / 2, y - size / 2, size, size);
}
