import { BRAWLER_BODY, brawlerPunchOrigin } from './brawler-punch.ts';
import type { HeroSprite } from '../catalog.ts';
import type { Direction, HeroCast, Pos } from './model.ts';
import { ATTACK_DIRECTIONS, facingToward } from '../directional-actor.ts';
import { GENERAL_SCALE, HERO_ATLAS_SCALE, HERO_BODY_HEIGHT, heroAtlasRenderScale } from '../hero-attack-atlas.ts';

type Socket = readonly [x: number, y: number];
type EightSockets = readonly [Socket, Socket, Socket, Socket, Socket, Socket, Socket, Socket];
// Release landmarks measured from the planted feet of the attack cels, in
// atlas pixels. North, NE, E, SE, S, SW, W, NW; no mirroring of asymmetric art.
const SOCKETS = {
  'hero-guan-yu': [[50,-47],[61,-63],[74,-57],[57,-43],[-15,-11],[-33,-13],[-69,-26],[-51,-49]],
  'hero-zhuge-liang': [[35,-54],[37,-52],[36,-47],[33,-40],[-5,-17],[-30,-23],[-48,-41],[-41,-53]],
  'hero-lu-bu': [[48,-52],[50,-59],[66,-48],[44,-34],[2,-15],[-40,-12],[-59,-35],[-55,-57]],
  'hero-diao-chan': [[33,-55],[43,-49],[46,-44],[37,-38],[0,-19],[-25,-25],[-43,-41],[-47,-57]],
  'hero-sima-yi': [[35,-59],[39,-65],[43,-45],[35,-39],[-2,-14],[-39,-28],[-52,-41],[-49,-58]],
  'hero-cao-cao': [[35,-60],[45,-65],[51,-48],[44,-28],[-2,-13],[-29,-15],[-53,-34],[-54,-60]],
  'hero-liu-bei': [[23,-50],[36,-63],[43,-45],[39,-33],[0,-18],[-31,-22],[-44,-34],[-45,-56]],
  'hero-zhou-yu': [[37,-56],[46,-60],[48,-41],[35,-31],[-6,-15],[-32,-20],[-48,-35],[-45,-60]],
  'hero-zhang-fei': [[20,-88],[54,-88],[77,-52],[63,-31],[0,-12],[-36,-12],[-83,-31],[-69,-73]],
} as const satisfies Record<Exclude<HeroSprite, 'hero-scientist' | 'hero-brawler'>, EightSockets>;

// Replacement release cels move the visible palm/blade, not the projectile
// origin or hit path. Values are relative to the atlas foot anchor, after
// removing the legacy per-direction width correction from the release art.
const VISUAL_SOCKETS: Partial<Record<HeroSprite, EightSockets>> = {
  'hero-zhou-yu': [[29,-69],[38,-61],[21,-41],[7,-32],[-23,-41],[-40,-61],[-36,-43],[-34,-66]],
  'hero-zhang-fei': [[46,-122],[49,-107],[34,-117],[-7,-107],[-30,-120],[-40,-115],[-32,-116],[-42,-125]],
  'hero-lu-bu': [[-1,-125],[54,-94],[57,-49],[47,-44],[28,-52],[-46,-39],[-51,-54],[-64,-61]],
  'hero-liu-bei': [[0,-126],[39,-72],[54,-37],[18,-36],[0,-42],[-18,-27],[-47,-38],[-42,-66]],
  'hero-guan-yu': [[23,-31],[48,-63],[42,-18],[51,-2],[-1,-7],[-46,-10],[-47,-16],[-59,-51]],
  'hero-diao-chan': [[38,-69],[38,-59],[30,-52],[25,-51],[1,-47],[-40,-57],[-43,-66],[-40,-67]],
  'hero-sima-yi': [[26,-70],[23,-55],[41,-50],[8,-15],[-13,-42],[-36,-39],[-30,-46],[-27,-57]],
  'hero-cao-cao': [[45,-98],[50,-85],[42,-84],[30,-65],[-38,-88],[-47,-89],[-46,-79],[-45,-90]],
  'hero-zhuge-liang': [[30,-60],[32,-54],[32,-37],[18,-24],[-12,-31],[-27,-26],[-33,-34],[-23,-58]],
};

const ORIGIN = { x: 0, y: 0 };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const TORSO_Y = -40;

function direction(dirX: number, dirY: number): Direction {
  const length = Math.hypot(dirX, dirY);
  return length > 1e-6 ? { dirX: dirX / length, dirY: dirY / length } : { dirX: 0, dirY: -1 };
}

export type HeroCastSocket = Pos & Direction & { behind: boolean };

/** Choose the visible release direction only; the simulation still aims at the actual hit center. */
export function heroReleaseDirection(socket: HeroCastSocket, projected: Direction): Direction {
  const forward = socket.dirX * projected.dirX + socket.dirY * projected.dirY;
  return forward <= 0 || (socket.behind && projected.dirY >= 0) ? socket : projected;
}

type Cast = Omit<HeroCast, 'projectileY'>;

function castSocket(cast: Cast, lean: number, sockets?: EightSockets, atlasScale = HERO_ATLAS_SCALE): HeroCastSocket {
  const { dirX, dirY } = direction(cast.dirX, cast.dirY);
  const facing = facingToward(ORIGIN, { x: dirX, y: dirY });
  const row = facing === 'idle' ? 0 : ATTACK_DIRECTIONS.indexOf(facing);
  if (cast.hero === 'hero-brawler') {
    return { ...brawlerPunchOrigin(cast, { dirX, dirY }, GENERAL_SCALE * HERO_BODY_HEIGHT / BRAWLER_BODY.height), dirX, dirY, behind: facing.startsWith('north') };
  }
  const [sx, sy] = cast.hero === 'hero-scientist' ? [0, -35] : (sockets ?? SOCKETS[cast.hero])[row];
  const scale = GENERAL_SCALE * atlasScale;
  let x = sx * scale * lean, y = mix(TORSO_Y, sy * scale, lean);
  // At point-blank range use the part of the weapon nearer the grip, not a
  // blade tip that has already passed the target in screen space.
  const forward = x * dirX + (y - TORSO_Y) * dirY;
  const excess = Math.max(0, forward - cast.targetDistance * .63);
  x -= dirX * excess; y -= dirY * excess;
  return { x: cast.x + x, y: cast.y + y, dirX, dirY, behind: facing.startsWith('north') };
}

export function heroCastSocket(cast: Cast, lean = 1): HeroCastSocket {
  return castSocket(cast, lean);
}

export function heroVisualCastSocket(cast: Cast, physical?: HeroCastSocket): HeroCastSocket {
  if (cast.hero === 'hero-scientist') return physical ?? heroCastSocket(cast);
  // Only the visual attachment follows the new art scale. The physical
  // projectile and hit path still use the original simulation coordinates.
  return castSocket(cast, 1, VISUAL_SOCKETS[cast.hero], heroAtlasRenderScale(cast.hero));
}

/** Keep the windup attachment distinct from the release-frame weapon tip. */
export function heroChargeVisualSocket(cast: Cast, lean: number): HeroCastSocket {
  return castSocket(cast, lean, undefined, heroAtlasRenderScale(cast.hero));
}
