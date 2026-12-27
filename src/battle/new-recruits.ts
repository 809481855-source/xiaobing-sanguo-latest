import bank from '../../assets/battle/new-troops/manifest.json' with { type: 'json' };
import { ATTACK_DIRECTIONS } from './directional-actor.ts';
import { troopVisualFacing, troopVisuallyWalking } from './combat/troop-presentation.ts';
import { STRIKE_TIME } from './combat/config.ts';
import type { Soldier } from './combat/model.ts';
import type { Art } from './art.ts';

export type NewRecruitKind = keyof typeof bank.units;
export const NEW_RECRUITS = bank.units;
/** Both story zombies use the prior eye-to-foot calibration, enlarged 15% at the user's request.
 * One uniform factor per character applies to every walk/attack direction and pose. */
export const recruitVisualScale = (kind: NewRecruitKind | undefined, storyZombie?: Soldier['storyZombie'],
  storyBrawlerMinion?: Soldier['storyBrawlerMinion'], storyDemonMinion?: Soldier['storyDemonMinion']) =>
  storyZombie === 'technician' ? 1.15 * 40 / 42 : storyZombie === 'researcher' ? 1.15
    : storyBrawlerMinion ? 1.1 : storyDemonMinion ? 1 : kind === 'troop5' ? 1.35 : 1;
export const NEW_RECRUIT_WALK_SOURCES = [
  ['troop1North', 'assets/battle/new-troops/troop1-walk-north.png'],
  ['troop1South', 'assets/battle/new-troops/troop1-walk-south.png'],
  ['troop1NorthEast', 'assets/battle/new-troops/troop1-walk-north-east.png'],
  ['troop1East', 'assets/battle/new-troops/troop1-walk-east.png'],
  ['troop1SouthEast', 'assets/battle/new-troops/troop1-walk-south-east.png'],
  ['troop1SouthWest', 'assets/battle/new-troops/troop1-walk-south-west.png'],
  ['troop1West', 'assets/battle/new-troops/troop1-walk-west.png'],
  ['troop1NorthWest', 'assets/battle/new-troops/troop1-walk-north-west.png'],
  ['troop3North', 'assets/battle/new-troops/troop3-walk-north.png'],
  ['troop3NorthEast', 'assets/battle/new-troops/troop3-walk-north-east.png'],
  ['troop3East', 'assets/battle/new-troops/troop3-walk-east.png'],
  ['troop3SouthEast', 'assets/battle/new-troops/troop3-walk-south-east.png'],
  ['troop3SouthWest', 'assets/battle/new-troops/troop3-walk-south-west.png'],
  ['troop3West', 'assets/battle/new-troops/troop3-walk-west.png'],
  ['troop3NorthWest', 'assets/battle/new-troops/troop3-walk-north-west.png'],
  ['troop3South', 'assets/battle/new-troops/troop3-walk-south.png'],
  ['troop4North', 'assets/battle/new-troops/troop4-walk-north.png'],
  ['troop4NorthEast', 'assets/battle/new-troops/troop4-walk-north-east-repair-20261221.png'],
  ['troop4East', 'assets/battle/new-troops/troop4-walk-east.png'],
  ['troop4SouthEast', 'assets/battle/new-troops/troop4-walk-south-east-repair-20261221.png'],
  ['troop4South', 'assets/battle/new-troops/troop4-walk-south-repair-single-20261221.png'],
  ['troop4SouthWest', 'assets/battle/new-troops/troop4-walk-south-west-repair-20261221.png'],
  ['troop4West', 'assets/battle/new-troops/troop4-walk-west-repair-20261221.png'],
  ['troop4NorthWest', 'assets/battle/new-troops/troop4-walk-north-west-repair-20261221.png'],
  ['troop5North', 'assets/battle/new-troops/troop5-walk-north.png'],
  ['troop5NorthEast', 'assets/battle/new-troops/troop5-walk-north-east.png'],
  ['troop5East', 'assets/battle/new-troops/troop5-walk-east.png'],
  ['troop5SouthEast', 'assets/battle/new-troops/troop5-walk-south-east.png'],
  ['troop5South', 'assets/battle/new-troops/troop5-walk-south.png'],
  ['troop5SouthWest', 'assets/battle/new-troops/troop5-walk-south-west.png'],
  ['troop5West', 'assets/battle/new-troops/troop5-walk-west.png'],
  ['troop5NorthWest', 'assets/battle/new-troops/troop5-walk-north-west.png'],
  ['elite1North', 'assets/battle/new-troops/elite1-walk-north.png'],
  ['elite1NorthEast', 'assets/battle/new-troops/elite1-walk-north-east.png'],
  ['elite1SouthEast', 'assets/battle/new-troops/elite1-walk-south-east.png'],
  ['elite1East', 'assets/battle/new-troops/elite1-walk-east.png'],
  ['elite1South', 'assets/battle/new-troops/elite1-walk-south.png'],
  ['elite1West', 'assets/battle/new-troops/elite1-walk-west.png'],
  ['elite1SouthWest', 'assets/battle/new-troops/elite1-walk-south-west.png'],
  ['elite1NorthWest', 'assets/battle/new-troops/elite1-walk-north-west.png'],
  ['elite2North', 'assets/battle/new-troops/elite2-walk-north.png'],
  ['elite2NorthEast', 'assets/battle/new-troops/elite2-walk-north-east.png'],
  ['elite2SouthEast', 'assets/battle/new-troops/elite2-walk-south-east.png'],
  ['elite2SouthWest', 'assets/battle/new-troops/elite2-walk-south-west.png'],
  ['elite2West', 'assets/battle/new-troops/elite2-walk-west.png'],
  ['elite2NorthWest', 'assets/battle/new-troops/elite2-walk-north-west.png'],
  ['elite2East', 'assets/battle/new-troops/elite2-walk-east.png'],
  ['elite2South', 'assets/battle/new-troops/elite2-walk-south.png'],
] as const;
export type NewRecruitWalkKey = typeof NEW_RECRUIT_WALK_SOURCES[number][0];
/** Only explicitly reviewed directions are registered. Missing directions keep their own standing art. */
export const WALK_BY_DIRECTION: Partial<Record<NewRecruitKind, Partial<Record<typeof ATTACK_DIRECTIONS[number], NewRecruitWalkKey>>>> = {
  troop1: { north: 'troop1North', 'north-east': 'troop1NorthEast', east: 'troop1East', 'south-east': 'troop1SouthEast', south: 'troop1South', 'south-west': 'troop1SouthWest', west: 'troop1West', 'north-west': 'troop1NorthWest' },
  troop3: { north: 'troop3North', 'north-east': 'troop3NorthEast', east: 'troop3East', 'south-east': 'troop3SouthEast', south: 'troop3South', 'south-west': 'troop3SouthWest', west: 'troop3West', 'north-west': 'troop3NorthWest' },
  troop4: { north: 'troop4North', 'north-east': 'troop4NorthEast', east: 'troop4East', 'south-east': 'troop4SouthEast', south: 'troop4South', 'south-west': 'troop4SouthWest', west: 'troop4West', 'north-west': 'troop4NorthWest' },
  troop5: { north: 'troop5North', 'north-east': 'troop5NorthEast', east: 'troop5East', 'south-east': 'troop5SouthEast', south: 'troop5South', 'south-west': 'troop5SouthWest', west: 'troop5West', 'north-west': 'troop5NorthWest' },
  elite1: { north: 'elite1North', 'north-east': 'elite1NorthEast', east: 'elite1East', 'south-east': 'elite1SouthEast', south: 'elite1South', 'south-west': 'elite1SouthWest', west: 'elite1West', 'north-west': 'elite1NorthWest' },
  elite2: { north: 'elite2North', 'north-east': 'elite2NorthEast', east: 'elite2East', 'south-east': 'elite2SouthEast', south: 'elite2South', 'south-west': 'elite2SouthWest', west: 'elite2West', 'north-west': 'elite2NorthWest' },
};
export const NEW_RECRUIT_SOURCES = (Object.keys(NEW_RECRUITS) as NewRecruitKind[]).map(kind =>
  [kind, `assets/battle/new-troops/${NEW_RECRUITS[kind].file}`] as const);

/** Keep the same new soldier and pivot through entry, movement, attack and fall. */
export function newRecruitFrame(art: Art, unit: Soldier, time: number) {
  if (unit.storyZombie || unit.storyBrawlerMinion || unit.storyDemonMinion) {
    const image = unit.storyZombie ? art.storyZombies?.[unit.storyZombie]
      : unit.storyBrawlerMinion ? art.storyBrawlerMinions?.[unit.storyBrawlerMinion]
      : unit.storyDemonMinion ? art.storyDemonMinions?.[unit.storyDemonMinion] : undefined;
    if (!image) return;
    const releasing = unit.hp > 0 && time < unit.strikeUntil;
    const swingAt = unit.mode === 'windup' ? unit.swingAt : undefined;
    const row = ATTACK_DIRECTIONS.indexOf(troopVisualFacing(unit, time));
    const col = releasing ? unit.strikeUntil - time > STRIKE_TIME * .55 ? 2 : 3
      : swingAt !== undefined && swingAt - time <= unit.stats.windup * .74 ? 1 : 0;
    const walk = !releasing && unit.mode !== 'windup' && troopVisuallyWalking(unit, time)
      ? unit.storyZombie ? art.storyZombieWalks?.[unit.storyZombie]
        : unit.storyBrawlerMinion ? art.storyBrawlerMinionWalks?.[unit.storyBrawlerMinion]
        : unit.storyDemonMinion ? art.storyDemonMinionWalks?.[unit.storyDemonMinion] : undefined
      : undefined;
    return { kind: 'troop1' as const, image: walk ?? image, cell: { w: 184, h: 152, footX: 92, footY: 126 },
      sourceX: (walk ? Math.floor((unit.walkDistance ?? 0) / 8) % 4 : col) * 184, sourceY: row * 152 };
  }
  const kind = unit.recruitKind ?? (unit.troop === 'cavalry' ? 'troop5' : unit.troop === 'archer' ? 'troop4'
    : unit.troop === 'lancer' ? 'troop1' : 'troop3');
  const image = art.newRecruits?.[kind];
  if (!image) return;
  const spec = NEW_RECRUITS[kind];
  const releasing = unit.hp > 0 && time < unit.strikeUntil;
  const swingAt = unit.mode === 'windup' ? unit.swingAt : undefined;
  const row = ATTACK_DIRECTIONS.indexOf(troopVisualFacing(unit, time));
  const col = releasing ? unit.strikeUntil - time > STRIKE_TIME * .55 ? 2 : 3
    : swingAt !== undefined && swingAt - time <= unit.stats.windup * .74 ? 1 : 0;
  const cell = { w: spec.cell[0], h: spec.cell[1], footX: spec.foot[0], footY: spec.foot[1] };
  // Only individually registered walk strips are available; do not use attack poses as walk frames.
  // Distance comes from simulation movement and therefore freezes on pause.
  const walking = troopVisuallyWalking(unit, time);
  const walkKey = WALK_BY_DIRECTION[kind]?.[ATTACK_DIRECTIONS[row]];
  const walk = walking && walkKey ? art.newRecruitWalks?.[walkKey] : undefined;
  if (walk) return { kind, image: walk, cell, sourceX: (Math.floor((unit.walkDistance ?? 0) / 8) % 4) * cell.w, sourceY: 0 };
  return { kind, image, cell, sourceX: col * cell.w, sourceY: row * cell.h };
}
