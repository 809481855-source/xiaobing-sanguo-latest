import { BRAWLER_BODY } from './combat/brawler-punch.ts';
import type { BrawlerSlamCast } from '../story/brawler-slam.ts';
import { SCIENTIST_RESCUE, scientistRescueCel } from '../story/scientist-rescue.ts';
import { SCIENTIST_THROW, SCIENTIST_THROW_DIRECTIONS, scientistThrowPhase, scientistThrowRow } from './scientist-throw.ts';
import type { Art } from './art.ts';
import { HERO_DIRECTION_FRAMES, SPRITES } from './catalog.ts';
import type { HeroDirectionSprite, HeroSprite } from './catalog.ts';
import type { Soldier } from './combat/model.ts';
import { SCIENTIST_BODY, SCIENTIST_DIRECTIONS } from './scientist-anatomy.ts';
import { facingToward } from './directional-actor.ts';
import { HERO_ARRIVAL_POSE_TIME, STRIKE_TIME } from './combat/config.ts';
import { GUAN_YU_HEAD_Y, HERO_ATLAS_SCALE, HERO_ATTACK_CELL, HERO_ATTACK_DIRECTIONS, HERO_BODY_HEIGHT, HERO_PORTRAIT_HEAD_Y, heroAtlasRenderScale, heroFallbackRenderScale, heroAttackAtlases } from './hero-attack-atlas.ts';
import type { HeroAttackFacing as HeroFacing } from './hero-attack-atlas.ts';
import type { AtlasImage } from './trimmed-atlas.ts';

const DIRECTIONAL_HEROES: Partial<Record<HeroSprite, Record<HeroFacing, HeroDirectionSprite>>> = {
  'hero-guan-yu': {
    north: 'hero-guan-yu-north', 'north-east': 'hero-guan-yu-north-east', east: 'hero-guan-yu-east',
    'south-east': 'hero-guan-yu-south-east', south: 'hero-guan-yu-south', 'south-west': 'hero-guan-yu-south-west',
    west: 'hero-guan-yu-west', 'north-west': 'hero-guan-yu-north-west',
  },
};
const ORIGIN = { x: 0, y: 0 };

/** The combat sim owns targeting; art only interprets its current aim or the released strike. */
export function heroBattleFacing(unit: Soldier, time: number): HeroFacing {
  const idle = unit.team === 'ally' ? 'north' : 'south';
  const followStrike = time < Math.max(unit.strikeUntil, unit.thunderCast?.until ?? 0, unit.thunderRecoverUntil ?? 0)
    ? unit.strikeDirection : undefined;
  if (!followStrike && unit.enteredAt !== undefined && time - unit.enteredAt < HERO_ARRIVAL_POSE_TIME) return idle;
  const vector = followStrike ? { x: followStrike.dirX, y: followStrike.dirY }
    : unit.targetId || !unit.hp ? { x: unit.aimX, y: unit.aimY } : undefined;
  const facing = facingToward(ORIGIN, vector);
  return facing === 'idle' ? idle : facing;
}

type Pose = {
  // topY is the top of the head reference, not the top of an extended weapon.
  w: number; h: number; footX: number; footY: number; topY: number; scale: number;
  legacy: boolean;
};
/** Generic stand-in for a missing optional body or portrait. */
export function drawHeroPlaceholder(ctx: CanvasRenderingContext2D, x: number, y: number, size: number) {
  ctx.save();
  ctx.fillStyle = '#484054';
  ctx.strokeStyle = '#d9c3e8';
  ctx.lineWidth = Math.max(1, size * .04);
  ctx.beginPath();
  ctx.ellipse(x, y + size * .19, size * .30, size * .29, 0, 0, Math.PI * 2);
  ctx.fill(); ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, y - size * .25, size * .19, 0, Math.PI * 2);
  ctx.fill(); ctx.stroke();
  ctx.restore();
}

type StillHeroFrame = Pose & { image?: CanvasImageSource; source?: undefined };
export type HeroFrame = StillHeroFrame | (Pose & { image: AtlasImage; source: { x: number; y: number } });

/** All timing comes from the same simulated windup and release in both modes. */
export function heroAttackColumn(unit: Soldier, time: number): number {
  if (!unit.hp) return 0;
  if (time < (unit.thunderCast?.until ?? 0)) return 2;
  if (time < (unit.thunderRecoverUntil ?? 0)) return 3;
  if (time < unit.strikeUntil) return unit.strikeUntil - time > STRIKE_TIME * .55 ? 2 : 3;
  if (unit.mode === 'windup' && unit.swingAt !== undefined && unit.swingAt - time <= unit.stats.windup * .74) return 1;
  return 0;
}

export function heroCombatFrame(art: Art, hero: HeroSprite, unit: Soldier, time: number, inBattle: boolean, authoredPose?: { facing: HeroFacing; column: number }): HeroFrame {
  if (!inBattle && hero === 'hero-scientist') return scientistFacingFrame(art, 1, 'south') ?? heroFrame(art, hero);
  if (!inBattle && hero === 'hero-brawler') return heroFrame(art, hero);
  if (hero === 'hero-brawler') return brawlerCombatFrame(art, unit, time) ?? heroFrame(art, hero);
  if (hero === 'hero-scientist') return scientistCrushFrame(art, 1, unit, time) ?? scientistFrame(art, 1, unit, time) ?? heroFrame(art, hero);
  const facing = authoredPose?.facing ?? (inBattle ? heroBattleFacing(unit, time) : 'south');
  const atlas = art.heroAttacks?.[hero];
  if (!atlas?.directions[facing]) return heroFrame(art, hero, facing);
  const column = authoredPose?.column ?? (inBattle ? heroAttackColumn(unit, time) : 0);
  // All poses of this hero keep one mother-sheet scale and foot anchor;
  // a turn changes only the source row, never the destination rectangle.
  return {
    ...HERO_ATTACK_CELL, topY: HERO_ATTACK_CELL.footY - HERO_BODY_HEIGHT / HERO_ATLAS_SCALE,
    scale: heroAtlasRenderScale(hero), legacy: false, image: atlas.image,
    source: { x: column * HERO_ATTACK_CELL.w, y: HERO_ATTACK_DIRECTIONS.indexOf(facing) * HERO_ATTACK_CELL.h },
  };
}

/** Use the original pose if a directional pose isn't available. */
export function heroFrame(art: Art, hero: HeroSprite, facing: HeroFacing = 'south'): StillHeroFrame {
  const key = DIRECTIONAL_HEROES[hero]?.[facing];
  if (key && art[key]) {
    const frame = HERO_DIRECTION_FRAMES[key];
    const topY = GUAN_YU_HEAD_Y[key];
    // The packer registers these original poses with the same vertical scale.
    const scale = heroAtlasRenderScale(hero) * (HERO_BODY_HEIGHT / HERO_ATLAS_SCALE) / (frame.footY - topY);
    return { ...frame, topY, image: art[key], scale, legacy: false };
  }
  const [footX, footY] = HERO_FEET[hero];
  const topY = HERO_PORTRAIT_HEAD_Y[hero];
  return { ...SPRITES[hero], image: art[hero], footX, footY, topY, scale: heroFallbackRenderScale(hero, footY, topY), legacy: !heroAttackAtlases[hero] };
}

/** One authored still per direction from the supplied character sheets; no attack cels yet. */
export function scientistFrame(art: Art, form: 1 | 2, unit: Soldier, time: number): HeroFrame | undefined {
  return scientistFacingFrame(art, form, heroBattleFacing(unit, time));
}

export function scientistFacingFrame(art: Art, form: 1 | 2, facing: HeroFacing): HeroFrame | undefined {
  const image = art.storyBodies?.[form];
  if (!image) return undefined;
  const { w, h, footX, footY, height: body } = SCIENTIST_BODY;
  const index = SCIENTIST_DIRECTIONS.indexOf(facing);
  return { w, h, footX, footY, topY: footY - body, scale: HERO_BODY_HEIGHT / body, legacy: false, image,
    source: { x: (index % 4) * w, y: Math.floor(index / 4) * h } };
}

// Ground contacts in original PNG pixels, centered between the soles (or on
// the hem when the feet are hidden). Weapon tips and shadow padding are excluded.
function brawlerCell(image: CanvasImageSource, col: number, row: number): HeroFrame {
  const { w, h, footX, footY, height } = BRAWLER_BODY;
  return { w, h, footX, footY, topY: footY - height, scale: HERO_BODY_HEIGHT / height,
    legacy: false, image, source: { x: col * w, y: row * h } };
}

function brawlerStill(art: Art, facing: HeroFacing) {
  const i = HERO_ATTACK_DIRECTIONS.indexOf(facing);
  return art.brawlerStills && brawlerCell(art.brawlerStills, i % 4, Math.floor(i / 4));
}

export function brawlerCombatFrame(art: Art, unit: Soldier, time: number, slam?: BrawlerSlamCast) {
  const locked = slam ? facingToward(ORIGIN, { x: unit.aimX, y: unit.aimY }) : undefined;
  const facing = locked && locked !== 'idle' ? locked : heroBattleFacing(unit, time);
  let col = heroAttackColumn(unit, time);
  if (slam && time >= slam.at) {
    const charging = time < slam.launchAt;
    const heavyRow = facing === 'south' ? 0 : facing === 'south-west' ? 1 : facing === 'south-east' ? 2 : -1;
    if (heavyRow >= 0 && art.brawlerHeavyPose && charging) {
      const w = 202, h = 188, footY = 200 * h / 208, height = 166 * h / 208;
      return { w, h, footX: w / 2, footY, topY: footY - height, scale: HERO_BODY_HEIGHT / height,
        legacy: false, image: art.brawlerHeavyPose, source: { x: 0, y: heavyRow * h } } satisfies HeroFrame;
    }
    col = charging ? 1 : 0;
  }
  const image = art.brawlerPunch;
  return col && image ? brawlerCell(image, col - 1, HERO_ATTACK_DIRECTIONS.indexOf(facing)) : brawlerStill(art, facing);
}

export function brawlerLeapFrame(art: Art, cel: number) {
  if (cel >= 8 || !art.brawlerLeap) return brawlerStill(art, 'south');
  const w = 256, h = 216, footY = 258 * h / 272, height = 216 * h / 272;
  return { w, h, footX: 128, footY, topY: footY - height, scale: HERO_BODY_HEIGHT / height,
    legacy: false, image: art.brawlerLeap, source: { x: cel % 4 * w, y: Math.floor(cel / 4) * h } } satisfies HeroFrame;
}

export function brawlerRescueFrame(art: Art, age: number) {
  const R = SCIENTIST_RESCUE;
  if (age >= R.standing || !art.brawlerKneel) return brawlerStill(art, 'south');
  const i = age < .18 ? 0 : age < .39 ? 1 : age < R.contact ? 2
    : age < R.rise + .16 ? 3 : age < R.rise + .34 ? 1 : 0;
  return brawlerCell(art.brawlerKneel, i, 0);
}

export function scientistCrushFrame(art: Art, form: 1 | 2, unit: Soldier, time: number): HeroFrame | undefined {
  const cast = unit.scientistCrush, image = art.scientistThrow;
  if (!cast || !image) return undefined;
  const row = scientistThrowRow(cast.aim);
  if (row < 0) return undefined;
  const phase = scientistThrowPhase(cast.at, cast.releasedAt, time);
  const { w, h, footX, footY, height } = SCIENTIST_BODY;
  const { width } = SCIENTIST_THROW;
  return { w: width, h, footX: footX + (width - w) / 2, footY, topY: footY - height,
    scale: HERO_BODY_HEIGHT / height, legacy: false, image,
    source: { x: phase * width, y: ((form - 1) * SCIENTIST_THROW_DIRECTIONS.length + row) * h } };
}

/** Only the pre-combat doctor uses the front walk. Distance locks the gait to the entrance path and the battle clock. */
export function scientistEntranceFrame(art: Art, distanceToCenter: number): HeroFrame | undefined {
  if (!art.scientistWalk || distanceToCenter <= 5) return scientistFacingFrame(art, 1, 'south');
  const cycleDistance = 102, count = 8;
  const framesBeforeStop = Math.ceil(distanceToCenter * count / cycleDistance);
  // Count back from the landing pose (cell 1) so the last step always fits the stop.
  return scientistSheetCell(art.scientistWalk, (2 + count - framesBeforeStop % count) % count);
}

export function scientistRescueFrame(art: Art, age: number): HeroFrame | undefined {
  const cell = scientistRescueCel(age);
  return cell === undefined || !art.scientistKneel ? scientistFacingFrame(art, 1, 'south') : scientistSheetCell(art.scientistKneel, cell);
}

function scientistSheetCell(image: CanvasImageSource, index: number): HeroFrame {
  const { w, h, footX, footY, height: body } = SCIENTIST_BODY;
  return { w, h, footX, footY, topY: footY - body, scale: HERO_BODY_HEIGHT / body, legacy: false, image,
    source: { x: (index % 4) * w, y: Math.floor(index / 4) * h } };
}

export const HERO_FEET = {
  'hero-scientist': [50, 156],
  'hero-brawler': [72, 156],
  'hero-cao-cao': [136, 148],
  'hero-diao-chan': [136, 148],
  'hero-guan-yu': [136, 148],
  'hero-liu-bei': [136, 148],
  'hero-lu-bu': [136, 148],
  'hero-sima-yi': [136, 148],
  'hero-zhang-fei': [136, 148],
  'hero-zhou-yu': [136, 148],
  'hero-zhuge-liang': [136, 148],
} as const satisfies Record<HeroSprite, readonly [x: number, y: number]>;

type Outline = readonly (readonly [x: number, y: number])[];

// The PSD cuts combine each general with an opaque gray ground ellipse. These
// lower silhouette contours are in original PNG pixels: clip below the hems,
// boots and weapon tips without moving the anchors or changing the source art.
// Sima Yi's sprite has no ellipse and needs no clip.
const LOWER_OUTLINES: Partial<Record<HeroSprite, Outline>> = {
  'hero-cao-cao': [
    [0, 109], [3.5, 109], [5.5, 116], [8.5, 119], [17.5, 123], [22.5, 123], [24.5, 121], [27.5, 121],
    [29.5, 122], [32.5, 127], [33.5, 127], [36.5, 130], [38.5, 131], [41.5, 131], [42.5, 130], [51.5, 130],
    [52.5, 129], [54.5, 129], [58.5, 124], [66.5, 124], [70.5, 129], [72.5, 130], [83.5, 130], [84.5, 129],
    [86.5, 129], [89.5, 126], [91.5, 122], [93.5, 122], [96.5, 120], [98.5, 120], [101.5, 122], [105.5, 122],
    [106.5, 121], [109.5, 121], [115.5, 118], [116.5, 116], [117.5, 116], [121, 109],
  ],
  'hero-diao-chan': [
    [0, 112], [6.5, 112], [13.5, 118], [17.5, 119], [18.5, 120], [20.5, 120], [21.5, 125], [23.5, 127],
    [27.5, 129], [29.5, 129], [30.5, 130], [33.5, 130], [34.5, 131], [43.5, 131], [44.5, 132], [50.5, 132],
    [51.5, 133], [61.5, 133], [62.5, 132], [67.5, 132], [68.5, 133], [73.5, 133], [74.5, 132], [79.5, 132],
    [80.5, 131], [82.5, 132], [85.5, 132], [86.5, 131], [90.5, 131], [93.5, 129], [100.5, 129], [105.5, 125],
    [106.5, 123], [107.5, 112], [120, 112],
  ],
  'hero-liu-bei': [
    [0, 120], [12.5, 120], [16.5, 125], [26.5, 130], [32.5, 130], [35.5, 128], [38.5, 134], [42.5, 137],
    [45.5, 137], [46.5, 138], [54.5, 138], [55.5, 137], [57.5, 137], [59.5, 135], [64.5, 139], [68.5, 140],
    [75.5, 135], [76.5, 135], [78.5, 137], [81.5, 137], [82.5, 138], [92.5, 137], [97.5, 133], [99.5, 128],
    [101.5, 128], [102.5, 127], [105.5, 129], [108.5, 129], [109.5, 128], [114.5, 127], [118.5, 125], [123.5, 120],
    [134, 120],
  ],
  'hero-lu-bu': [
    [0, 124], [4.5, 124], [5.5, 130], [11.5, 134], [13.5, 134], [14.5, 135], [18.5, 135], [19.5, 136],
    [23.5, 134], [27.5, 136], [33.5, 136], [34.5, 139], [37.5, 142], [39.5, 143], [43.5, 143], [44.5, 144],
    [48.5, 144], [49.5, 143], [53.5, 143], [55.5, 142], [58.5, 137], [60.5, 138], [67.5, 138], [72.5, 143],
    [85.5, 143], [90.5, 139], [92.5, 135], [98.5, 135], [102.5, 133], [108.5, 133], [109.5, 132], [110.5, 140],
    [111.5, 142], [113.5, 143], [119.5, 143], [122.5, 139], [123.5, 127], [124.5, 124], [153, 124],
  ],
  'hero-zhang-fei': [
    [0, 111], [12.5, 111], [14.5, 113], [17.5, 113], [19.5, 114], [21.5, 119], [23.5, 121], [27.5, 122],
    [29.5, 127], [33.5, 130], [36.5, 130], [37.5, 131], [45.5, 131], [46.5, 130], [50.5, 129], [53.5, 124],
    [63.5, 124], [68.5, 130], [71.5, 130], [72.5, 131], [78.5, 131], [79.5, 130], [83.5, 130], [85.5, 129],
    [88.5, 125], [89.5, 121], [95.5, 119], [97.5, 117], [98.5, 111], [106.5, 111], [107.5, 127], [110.5, 130],
    [115.5, 130], [118.5, 128], [119.5, 126], [120.5, 111], [129, 111],
  ],
};

/** Clip in sprite space so the silhouette follows the pose and hit flash. Caller saves/restores the context. */
export function clipHeroGroundShadow(ctx: CanvasRenderingContext2D, hero: HeroSprite, left: number, top: number, scale: number) {
  const outline = LOWER_OUTLINES[hero];
  if (!outline) return;
  const right = left + SPRITES[hero].w * scale;
  ctx.beginPath();
  // Extend beyond the PNG sides and top so their antialiasing stays untouched.
  ctx.moveTo(left - 1, top - 1);
  ctx.lineTo(left - 1, top + outline[0][1] * scale);
  for (const [x, y] of outline) ctx.lineTo(left + x * scale, top + y * scale);
  ctx.lineTo(right + 1, top + outline[outline.length - 1][1] * scale);
  ctx.lineTo(right + 1, top - 1);
  ctx.closePath();
  ctx.clip();
}
