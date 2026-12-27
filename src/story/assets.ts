import { DEMON_LUBU_ART } from './demon-lubu-assets.ts';

export const STORY_TERRAIN = {
  scientist: 'assets/story/scientist-battlefield.jpg',
  brawler: 'assets/story/brawler-battlefield.jpg',
  demonLubu: 'assets/story/demon-lubu-battlefield-purple.jpg',
} as const;

export const PORTAL_ART = {
  machine: 'assets/story/time-machine.png', lever: 'assets/story/time-lever.png',
  // Source filenames predate their narrative order: the clean coat is the doctor.
  first: 'assets/story/scientist-form-2.png', second: 'assets/story/scientist-form-1.webp',
  doctorWalk: 'assets/story/scientist-walk-front.webp',
  doctorKneel: 'assets/story/scientist-kneel-front.webp',
  crushThrow: 'assets/story/scientist-crush-throw.webp',
  portrait: 'assets/story/scientist-portrait.png',
  blackHole: 'assets/story/scientist-black-hole.png',
  crushCast: 'assets/story/scientist-crush-cast.png',
  crushWake: 'assets/story/scientist-crush-wake.png',
  crushBurst: 'assets/story/scientist-crush-burst.png',
  riftCast: 'assets/story/scientist-rift-cast.webp',
  riftLoop: 'assets/story/scientist-rift-loop.webp',
} as const;

export const BRAWLER_ART = {
  portrait: 'assets/story/brawler-portrait.png',
  stills: 'assets/story/brawler-stills.webp',
  punch: 'assets/story/brawler-punch.webp',
  rescueWisp: 'assets/story/scientist-rescue-wisp.webp',
  kneel: 'assets/story/brawler-kneel.webp',
  leap: 'assets/story/brawler-leap.webp',
  heavyPose: 'assets/story/brawler-heavy-pose.webp',
  landing: 'assets/story/brawler-landing-glow.webp',
  punchFx: 'assets/story/brawler-fire-punch.webp',
} as const;

export const STORY_ZOMBIES = {
  researcher: 'assets/story/zombie-researcher-attacks.png',
  technician: 'assets/story/zombie-technician-attacks.png',
} as const;

export const STORY_ZOMBIE_WALKS = {
  researcher: 'assets/story/zombie-researcher-walk.png',
  technician: 'assets/story/zombie-technician-walk.png',
} as const;

export const BRAWLER_MINIONS = {
  boxer: 'assets/story/brawler-minion-boxer-attacks.png',
  guard: 'assets/story/brawler-minion-guard-attacks.png',
} as const;

export const BRAWLER_MINION_WALKS = {
  boxer: 'assets/story/brawler-minion-boxer-walk.png',
  guard: 'assets/story/brawler-minion-guard-walk.png',
} as const;

/** Provisional third-chapter infantry atlases; art can be refined independently of combat. */
export const DEMON_MINIONS = {
  shield: 'assets/story/demon-minion-shield-attacks.png',
  halberd: 'assets/story/demon-minion-halberd-attacks.png',
} as const;

export const DEMON_MINION_WALKS = {
  shield: 'assets/story/demon-minion-shield-walk.png',
  halberd: 'assets/story/demon-minion-halberd-walk.png',
} as const;

export const STORY_RESOURCES = [
  ...[...Object.values(PORTAL_ART), ...Object.values(BRAWLER_ART), ...Object.values(STORY_ZOMBIES), ...Object.values(STORY_ZOMBIE_WALKS), ...Object.values(BRAWLER_MINIONS), ...Object.values(BRAWLER_MINION_WALKS), ...Object.values(DEMON_MINIONS), ...Object.values(DEMON_MINION_WALKS)].map(path => ({
    path, mime: path.endsWith('.webp') ? 'image/webp' : 'image/png', group: 'story',
  } as const)),
  ...Object.values(DEMON_LUBU_ART).map(path => ({ path, mime: 'image/webp', group: 'story' } as const)),
  ...Object.values(STORY_TERRAIN).map(path => ({ path, mime: 'image/jpeg', group: 'story' } as const)),
];
