import { ATTACK_DIRECTIONS } from '../src/battle/directional-actor.ts';
import { NEW_RECRUITS, NEW_RECRUIT_WALK_SOURCES, WALK_BY_DIRECTION } from '../src/battle/new-recruits.ts';

/** Derived from the same registration the game uses, so previews never invent a walk strip. */
export function soldierPreviewConfig() {
  const paths = Object.fromEntries(NEW_RECRUIT_WALK_SOURCES);
  const units = Object.fromEntries(Object.entries(NEW_RECRUITS).map(([kind, unit]) => {
    const walks = Object.fromEntries(Object.entries(WALK_BY_DIRECTION[kind] ?? {}).map(([direction, key]) => {
      if (!paths[key]) throw new Error(`Missing preview walk path: ${kind}/${direction}/${key}`);
      return [direction, paths[key]];
    }));
    return [kind, { name: unit.name, airborne: kind === 'troop2', image: `assets/battle/new-troops/${unit.file}`, cell: unit.cell, foot: unit.foot, walks }];
  }));
  return { directions: ATTACK_DIRECTIONS, units };
}
