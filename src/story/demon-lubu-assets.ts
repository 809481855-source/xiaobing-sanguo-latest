/** Temporary third-chapter art. These sheets are drafts, not approved final animation. */
export const DEMON_LUBU_ART = {
  idle: 'assets/story/demon-lubu/idle.webp',
  entranceRift: 'assets/story/demon-lubu/entrance-rift-hd.webp',
  slam: 'assets/story/demon-lubu/slam-draft.webp',
  roarA: 'assets/story/demon-lubu/roar-draft-a.webp',
  roarB: 'assets/story/demon-lubu/roar-draft-b.webp',
  summonA: 'assets/story/demon-lubu/summon-draft-a.webp',
  ghostHorse: 'assets/story/demon-lubu/ghost-horse-draft.webp',
  slamFx: 'assets/story/demon-lubu/fan-slash-2k.webp',
  roarFx: 'assets/story/demon-lubu/optimized-sonic.webp',
  impactFx: 'assets/story/demon-lubu/optimized-impact.webp',
} as const;

/** Source grid dimensions; no invented frames or effects are included. */
export const DEMON_LUBU_DRAFT_GRIDS = {
  slam: { columns: 4, rows: 1, frames: 4 },
  roarA: { columns: 4, rows: 4, frames: 16 },
  roarB: { columns: 4, rows: 4, frames: 16 },
  summonA: { columns: 4, rows: 4, frames: 16 },
  ghostHorse: { columns: 4, rows: 4, frames: 16 },
} as const;
