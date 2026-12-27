import { DEMON_LUBU_ART } from '../story/demon-lubu-assets.ts';
import { drawModes, modeLayout, modeMenuLayout } from '../app/modes.ts';
import { drawMenuScene, MenuSceneClock } from '../app/menu-scene.ts';
import type { MenuSceneArt } from '../app/menu-scene.ts';
import { ALL_HEROES, HeroCollection } from '../app/hero-collection.ts';
import type { HeroCollectionStorage } from '../app/hero-collection.ts';
import { drawHeroes, heroesLayout } from '../app/heroes-screen.ts';
import { challengeLayout, drawChallengeHud } from '../challenge/hud.ts';
import { ChallengeState } from '../challenge/state.ts';
import { SCIENTIST, STORY_EPISODES, StoryState } from '../story/episode.ts';
import { BRAWLER_ART, BRAWLER_MINIONS, BRAWLER_MINION_WALKS, DEMON_MINIONS, DEMON_MINION_WALKS, PORTAL_ART, STORY_ZOMBIES, STORY_ZOMBIE_WALKS } from '../story/assets.ts';
import type { StoryBossHpOverrides } from '../story/boss-health.ts';
import type { StoryEpisode } from '../story/episode.ts';
import { BRAWLER_HERO } from './combat/brawler-punch.ts';
import { drawPortalFade, drawPortalScene, PORTAL_DEPARTURE, portalControls, portalHandoffOpacity, portalPose } from '../story/portal.ts';
import type { PortalSession } from '../story/portal.ts';
import { LORD_ATTACK_ATLAS } from './catalog.ts';
import type { HeroSprite } from './catalog.ts';
import { BATTLE_IMAGES, HERO_ATTACK_SOURCES } from '../resources.ts';
import { heroAttackAtlases } from './hero-attack-atlas.ts';
import type { HeroAttackArt } from './hero-attack-atlas.ts';
import { createAtlasLoader } from './trimmed-atlas.ts';
import { HERO_NAMES, loadBattleArt, loadBattleCoreArt, streamAttackArt, streamBattleEnhancements } from './art.ts';
import type { Art } from './art.ts';
import type { BattleAudio, UiCue } from './audio/audio.ts';
import { combatCues } from './audio/combat-cues.ts';
import type { TimedCue } from './audio/combat-cues.ts';
import { DEFAULT_BACKGROUND } from './background-catalog.ts';
import { BattleBackgrounds } from './background-rotation.ts';
import { BATTLE_INTRO, drawBattleIntro, introCartMotionTime } from './battle-intro.ts';
import { TROOP_NAMES } from './combat/config.ts';
import { HERO_CARD_ACTIONS } from './combat/player-progression.ts';
import { drawField } from './field.ts';
import { heroAtPoint, readyHeroUltimateAtPoint } from './hero-range-preview.ts';
import { battleShake } from './camera-shake.ts';
import { FramePacer } from './frame-pacer.ts';
import { beginHitStampFrame } from './hit-stamp.ts';
import { drawHud, text } from './hud.ts';
import { createImageLoader } from './image-loader.ts';
import type { ImageLoader } from './image-loader.ts';
import { drawLoginControls, isVolumeAction, loginLayout, toggleChannel, volumeChannel, volumeFromX } from './login-settings.ts';
import { backingSize, battleLayout, contains } from './layout.ts';
import { drawLogin, LOGIN_IMAGES } from './login.ts';
import type { Action, Control, Rect, Screen, ScreenPhase, Viewport, VolumeAction } from './layout.ts';
import { drawAutoBattlePressFeedback, drawProgressionHud, progressionLayout } from './progression-hud.ts';
import { drawSlotUnlockOverlay } from './slot-unlock-fx.ts';
import { BattleState } from './state.ts';

type Surface = Pick<HTMLCanvasElement, 'width' | 'height'>;
export type GameOptions = {
  surface: Surface;
  context: CanvasRenderingContext2D;
  requestFrame: (callback: (time: number) => void) => unknown;
  loadImage: ImageLoader;
  prepareBattleAssets?: () => Promise<void>;
  /** Online web opens immediately and streams rich attack art once units are on the field. */
  progressiveArt?: boolean;
  /** Web entry must show the actual login composite before enabling controls. */
  requireLoginArt?: boolean;
  onControls?: (controls: Control[], phase: ScreenPhase) => void;
  hitStampBudget?: number;
  artOnly?: boolean;
  /** Preview/fixture opt-out: enter the ready screen instead of running the automatic intro. */
  manualBattleStart?: boolean;
  audio?: BattleAudio;
  storySave?: { load(): boolean; unlock(): void };
  heroSave?: HeroCollectionStorage;
  storyRandom?: () => number;
  storyBossHp?: () => StoryBossHpOverrides;
  reduceMenuMotion?: () => boolean;
};

export class BattleGame {
  private readonly audioCues: TimedCue[] = [];
  private state: BattleState;
  private view: Viewport = { width: 1, height: 1, dpr: 1 };
  private layout = battleLayout(this.view);
  private art?: Art;
  private readonly backgrounds: BattleBackgrounds;
  private pendingRound?: 'start' | 'retry';
  private newBackgroundOnStart = false;
  private readonly loadImage: ImageLoader;
  private readonly loadOptionalImage: ImageLoader;
  private readonly heroPortraits: Partial<Record<HeroSprite, CanvasImageSource>> = {};
  private readonly collectionAtlases: Partial<Record<HeroSprite, HeroAttackArt>> = {};
  private battleLoad?: Promise<void>;
  private streamAttacks?: ReturnType<typeof streamAttackArt>;
  private enhancementsStarted = false;
  private loginReady = false;
  private pendingMode?: 'versus' | 'challenge';
  private modeStatus?: string;
  private readonly menuClock = new MenuSceneClock();
  private readonly menuArt: MenuSceneArt = {};
  private menuArtLoad?: Promise<void>;
  private frameQueued = false;
  private redrawRequested = false;
  private visible = true;
  private readonly pacer = new FramePacer();
  private previous?: number;
  private animationTime = 0;
  private screen: Screen = 'login';
  private challenge?: ChallengeState;
  private story?: StoryState;
  private portal?: PortalSession;
  private portalHandoff?: PortalSession;
  private normalTerrain?: CanvasImageSource;
  private readonly collection: HeroCollection;
  private collectionMessage?: string;
  private collectionPortraitsLoading = false;
  private settingsOpen = false;
  private loginImages: CanvasImageSource[] = [];
  private introArtQueued = false;
  private entranceTime?: number;
  private pressedRect?: Rect;
  private pressedAction?: Action;
  private pressTimer?: ReturnType<typeof setTimeout>;
  private pulse?: { rects: readonly Rect[]; color: string };
  private pulseTimer?: ReturnType<typeof setTimeout>;

  private options: GameOptions;

  constructor(options: GameOptions) {
    this.options = options;
    this.backgrounds = new BattleBackgrounds(options.loadImage, options.artOnly ? [DEFAULT_BACKGROUND] : undefined);
    this.loadImage = createImageLoader(options.loadImage, options.progressiveArt ? 6 : 4);
    this.loadOptionalImage = createImageLoader(options.loadImage, 2);
    // Ownership is save data, not the result of loading a portrait or a sprite sheet.
    let legacyRecruited = false;
    let saved: unknown;
    if (!options.artOnly) {
      try { legacyRecruited = options.storySave?.load() === true; } catch { /* Session only. */ }
      try { saved = options.heroSave?.load(); } catch { /* A broken new save must not hide a legacy unlock. */ }
    }
    this.collection = new HeroCollection(saved, legacyRecruited ? [SCIENTIST] : []);
    this.state = this.makeVersusState();
  }

  private makeVersusState() {
    return new BattleState(undefined, undefined, !this.options.artOnly, this.collection.recruited, this.collection.lineup);
  }

  private saveCollection() {
    try {
      if (this.options.heroSave) { this.options.heroSave.save(this.collection.snapshot()); return true; }
    } catch { /* Keep changes in this session. */ }
    return false;
  }

  async load() {
    if (this.options.artOnly) {
      await this.preloadBattle();
      this.applyBackground();
    }
    else if (this.options.progressiveArt && !this.options.requireLoginArt) this.warmIntroArt();
    else this.loginImages = await Promise.all(LOGIN_IMAGES.map(this.loadImage));
    this.loginReady = true;
    this.controlsChanged();
    this.schedule();
  }

  private warmIntroArt() {
    if (this.introArtQueued || this.loginImages.length) return;
    this.introArtQueued = true;
    // Give quick taps priority over the large decorative login picture on a cold link.
    setTimeout(() => {
      if ((this.screen !== 'login' && this.screen !== 'menu') || this.pendingMode) {
        this.introArtQueued = false;
        return;
      }
      void Promise.all(LOGIN_IMAGES.map(this.loadImage)).then(images => {
        this.loginImages = images;
        if (this.screen === 'login' || this.screen === 'menu') this.schedule();
      }, () => {}).finally(() => { this.introArtQueued = false; });
    }, 750);
  }

  preloadFirstBackground() { return this.backgrounds.prepareFirst(); }

  preloadBattleArt() {
    const progressive = this.options.progressiveArt && !this.options.artOnly;
    this.battleLoad ??= Promise.resolve().then(() => this.options.prepareBattleAssets?.())
      .then(() => (progressive ? loadBattleCoreArt : loadBattleArt)(this.loadImage))
      .then(art => {
        Object.assign(art, this.heroPortraits);
        this.art = art;
        if (progressive) this.streamAttacks = streamAttackArt(art, createImageLoader(this.options.loadImage, 2));
      }).catch(error => {
        this.battleLoad = undefined;
        throw error;
      });
    return this.battleLoad;
  }

  preloadBattle() {
    if (this.options.progressiveArt && !this.options.artOnly)
      return Promise.all([this.preloadBattleArt(), this.backgrounds.prepareFirst()]).then(() => {});
    return this.preloadBattleArt().then(() => this.backgrounds.prepare());
  }

  private applyBackground() {
    const image = this.backgrounds.take();
    // A later download failure must not replace a ready battlefield with a solid color.
    if (image) this.normalTerrain = image;
    if (this.art && this.normalTerrain) this.art.terrain = this.normalTerrain;
    this.newBackgroundOnStart = false;
  }

  private enterMode(screen: 'versus' | 'challenge' | 'story') {
    if (screen === 'story') {
      const portal = this.portal!;
      if (this.collection.visit(portal.episode.id)) this.saveCollection();
      this.portalHandoff = this.options.manualBattleStart ? undefined : portal;
      this.newBackgroundOnStart = false;
      this.art!.terrain = portal.terrain;
      this.story = new StoryState(portal.episode, this.collection.recruited,
        portal.episode.reward === SCIENTIST ? this.unlockScientist : portal.episode.reward === BRAWLER_HERO ? this.unlockBrawler : () => { if (this.collection.unlock(portal.episode.reward)) this.saveCollection(); },
        undefined, undefined, this.collection.lineup, this.options.storyBossHp?.());
      this.portal = undefined;
    } else {
      this.portalHandoff = undefined;
      this.applyBackground();
      if (this.collection.owns(SCIENTIST)) this.warmScientistArt(true);
    }
    if (screen === 'challenge') this.challenge ??= new ChallengeState(undefined, true, this.collection.recruited,
      undefined, this.collection.lineup);
    this.screen = screen;
    if (this.options.progressiveArt && !this.options.artOnly && !this.enhancementsStarted) {
      this.enhancementsStarted = true;
      streamBattleEnhancements(this.art!, createImageLoader(this.options.loadImage, 2), () => this.schedule());
    }
    this.pendingMode = undefined;
    this.modeStatus = undefined;
    this.previous = undefined;
    this.animationTime = 0;
    this.entranceTime = this.options.manualBattleStart ? undefined : 0;
    this.options.audio?.enter('ready');
    this.controlsChanged();
    this.schedule();
  }

  private unlockScientist = () => {
    if (!this.collection.unlock(SCIENTIST)) return;
    this.saveCollection();
    try { this.options.storySave?.unlock(); } catch { /* Session only. */ }
  };

  private unlockBrawler = () => {
    if (this.collection.unlock(BRAWLER_HERO)) this.saveCollection();
  };

  private prepareBrawlerArt(full = false) {
    const body = this.preloadBattleArt().then(async () => {
      const [portrait, stills, punch, punchFx] = await Promise.all([
        this.loadHeroPortrait(BRAWLER_HERO), this.loadImage(BRAWLER_ART.stills),
        this.loadImage(BRAWLER_ART.punch), this.loadImage(BRAWLER_ART.punchFx),
      ]);
      Object.assign(this.art!, { [BRAWLER_HERO]: portrait, brawlerStills: stills, brawlerPunch: punch, brawlerPunchFx: punchFx });
    });
    if (!full) return body;
    return Promise.all([body, this.loadImage(BRAWLER_ART.leap), this.loadImage(BRAWLER_ART.heavyPose),
      this.loadImage(BRAWLER_ART.landing), this.loadImage(BRAWLER_ART.kneel), this.loadImage(BRAWLER_ART.rescueWisp)])
      .then(([, leap, heavy, landing, kneel, wisp]) => {
        Object.assign(this.art!, { brawlerLeap: leap, brawlerHeavyPose: heavy, brawlerLanding: landing,
          brawlerKneel: kneel, scientistRescueWisp: wisp });
      });
  }

  private prepareScientistBody(load: ImageLoader) {
    if (this.art?.storyBodies?.[1]) return Promise.resolve();
    return load(PORTAL_ART.first).then(body => { (this.art!.storyBodies ??= {})[1] = body; });
  }

  private async prepareScientistSkills(load: ImageLoader) {
    if (this.art?.scientistBlink && this.art.scientistCrush && this.art.scientistThrow) return;
    const [blink, cast, wake, burst, throwPose] = await Promise.all([
      load(PORTAL_ART.blackHole), load(PORTAL_ART.crushCast), load(PORTAL_ART.crushWake),
      load(PORTAL_ART.crushBurst), load(PORTAL_ART.crushThrow),
    ]);
    Object.assign(this.art!, { scientistBlink: blink, scientistCrush: { cast, wake, burst }, scientistThrow: throwPose });
  }

  private warmScientistArt(withBody = false) {
    // On ordinary modes art is warmed as before: slow optional resources cannot block a battle.
    void this.loadHeroPortrait(SCIENTIST).catch(() => {});
    if (withBody) {
      void this.prepareScientistBody(this.loadOptionalImage).then(() => this.schedule(), () => {});
      void this.prepareScientistSkills(this.loadOptionalImage).then(() => this.schedule(), () => {});
    }
  }

  private portraitFor(hero: HeroSprite) { return this.art?.[hero] ?? this.heroPortraits[hero]; }

  private loadHeroPortrait(hero: HeroSprite) {
    const existing = this.portraitFor(hero);
    if (existing) return Promise.resolve(existing);
    const path = hero === SCIENTIST ? PORTAL_ART.portrait : hero === BRAWLER_HERO ? BRAWLER_ART.portrait
      : BATTLE_IMAGES.find(([key]) => key === hero)?.[1];
    if (!path) return Promise.reject(new Error(`Missing portrait path: ${hero}`));
    return this.loadOptionalImage(path).then(portrait => {
      this.heroPortraits[hero] = portrait;
      if (this.art) this.art[hero] = portrait;
      this.schedule();
      return portrait;
    });
  }

  private warmMenuArt() {
    if (this.menuArtLoad || (this.art?.['lord-player'] && this.art[LORD_ATTACK_ATLAS] && this.art.heroAttacks?.['hero-guan-yu'] && this.art.heroAttacks['hero-zhang-fei'])) return;
    const atlas = createAtlasLoader(this.loadImage);
    const warmHero = async (id: 'guan' | 'zhang', hero: HeroSprite) => {
      const source = HERO_ATTACK_SOURCES.find(([key]) => key === hero)?.[1];
      if (source) this.menuArt[id] = (this.art?.heroAttacks?.[hero] ?? this.collectionAtlases[hero])?.image ?? await atlas(source);
    };
    const warmLord = async (id: 'lord' | 'lordPoses', sprite: 'lord-player' | typeof LORD_ATTACK_ATLAS) => {
      const source = BATTLE_IMAGES.find(([key]) => key === sprite)?.[1];
      if (source) this.menuArt[id] = this.art?.[sprite] ?? await this.loadImage(source);
    };
    this.menuArtLoad = Promise.allSettled([
      warmLord('lord', 'lord-player'), warmHero('guan', 'hero-guan-yu'), warmHero('zhang', 'hero-zhang-fei'),
      warmLord('lordPoses', LORD_ATTACK_ATLAS),
    ]).then(() => {
      if (this.screen === 'menu') this.schedule();
    });
  }

  private get portraitStatus() {
    if (this.collectionPortraitsLoading) return 'loading';
    return ALL_HEROES.some(hero => heroAttackAtlases[hero] ? !(this.art?.heroAttacks?.[hero] ?? this.collectionAtlases[hero]) : !this.portraitFor(hero)) ? 'failed' : 'ready';
  }

  private warmCollectionPortraits() {
    if (this.collectionPortraitsLoading) return;
    this.collectionPortraitsLoading = true;
    const loadAtlas = createAtlasLoader(this.loadOptionalImage);
    void Promise.allSettled(ALL_HEROES.map(async hero => {
      const descriptor = heroAttackAtlases[hero];
      if (!descriptor) return this.loadHeroPortrait(hero);
      if (this.art?.heroAttacks?.[hero] ?? this.collectionAtlases[hero]) return;
      const path = HERO_ATTACK_SOURCES.find(([key]) => key === hero)?.[1];
      if (!path) throw new Error('Missing hero atlas: ' + hero);
      this.collectionAtlases[hero] = { image: await loadAtlas(path), directions: descriptor.directions };
    })).then(() => {
      this.collectionPortraitsLoading = false;
      if (this.screen === 'heroes') {
        this.controlsChanged();
        this.schedule();
      }
    });
  }

  private openStory() {
    const revisits = STORY_EPISODES.filter(episode => this.collection.visited(episode.id) || (episode.id !== 'demon-lubu' && this.collection.owns(episode.reward)));
    if (!revisits.length) { this.openPortal(); return; }
    this.portal = { episode: revisits[0], revisits, seconds: 0, failed: false };
    this.screen = 'portal';
    this.previous = undefined;
    this.controlsChanged();
    this.schedule();
  }

  private openPortal(episode: StoryEpisode = STORY_EPISODES[Math.floor((this.options.storyRandom ?? Math.random)() * STORY_EPISODES.length)]) {
    const portal: PortalSession = { episode, seconds: 0, failed: false };
    this.portal = portal;
    this.screen = 'portal';
    this.previous = undefined;
    this.controlsChanged();
    this.schedule();
    // A quick tap with progressive startup can arrive before the menu image is ready.
    // Prioritize that same artwork and do not run an invisible portal animation.
    const menuImage = this.loginImages[0] ? Promise.resolve() : this.loadImage(LOGIN_IMAGES[0]).then(image => {
      if (this.portal !== portal) return;
      this.loginImages[0] = image;
      this.previous = undefined;
      this.schedule();
    });
    const battleAssets = episode.id === 'demon-lubu' ? this.prepareDemonLubuArt() : episode.id === 'shattered-arena'
      ? Promise.all([this.prepareBrawlerArt(true), this.prepareBrawlerMinions(), this.collection.lineup.includes(SCIENTIST)
        ? this.preloadBattleArt().then(() => Promise.all([this.prepareScientistBody(this.loadImage), this.prepareScientistSkills(this.loadImage)])) : undefined])
      : this.prepareLabArt();
    void Promise.all([menuImage, this.loadImage(episode.background), battleAssets]).then(([, background]) => {
      if (this.portal !== portal) return;
      portal.terrain = background;
      this.schedule();
    }, error => {
      console.warn('剧情资源加载失败，可重试', error);
      if (this.portal !== portal) return;
      portal.failed = true;
      this.controlsChanged();
      this.schedule();
    });
  }

  private async prepareDemonLubuArt() {
    await this.preloadBattleArt();
    const entries = await Promise.all(Object.entries(DEMON_LUBU_ART).map(async ([key, path]) => [key, await this.loadImage(path)] as const));
    const [wisp, , , shield, halberd, shieldWalk, halberdWalk] = await Promise.all([
      this.loadImage(BRAWLER_ART.rescueWisp),
      this.collection.lineup.includes(BRAWLER_HERO) ? this.prepareBrawlerArt() : undefined,
      this.collection.lineup.includes(SCIENTIST) ? Promise.all([this.prepareScientistBody(this.loadImage), this.prepareScientistSkills(this.loadImage)]) : undefined,
      this.loadImage(DEMON_MINIONS.shield), this.loadImage(DEMON_MINIONS.halberd),
      this.loadImage(DEMON_MINION_WALKS.shield), this.loadImage(DEMON_MINION_WALKS.halberd),
    ]);
    this.art!.storyDemonMinions = { shield, halberd };
    this.art!.storyDemonMinionWalks = { shield: shieldWalk, halberd: halberdWalk };
    this.art!.demonLubu = Object.fromEntries(entries);
    this.art!.scientistRescueWisp = wisp;
  }

  private async prepareBrawlerMinions() {
    await this.preloadBattleArt();
    const [boxer, guard, boxerWalk, guardWalk] = await Promise.all([
      this.loadImage(BRAWLER_MINIONS.boxer), this.loadImage(BRAWLER_MINIONS.guard),
      this.loadImage(BRAWLER_MINION_WALKS.boxer), this.loadImage(BRAWLER_MINION_WALKS.guard),
    ]);
    this.art!.storyBrawlerMinions = { boxer, guard };
    this.art!.storyBrawlerMinionWalks = { boxer: boxerWalk, guard: guardWalk };
  }

  private async prepareLabArt() {
    this.warmScientistArt();
    const [, zombie, walk, kneel, wisp, riftCast, riftLoop, , , researcher, technician, researcherWalk, technicianWalk] = await Promise.all([
      this.preloadBattleArt(), this.loadImage(PORTAL_ART.second), this.loadImage(PORTAL_ART.doctorWalk),
      this.loadImage(PORTAL_ART.doctorKneel), this.loadImage(BRAWLER_ART.rescueWisp),
      this.loadImage(PORTAL_ART.riftCast), this.loadImage(PORTAL_ART.riftLoop),
      this.preloadBattleArt().then(() => Promise.all([this.prepareScientistBody(this.loadImage), this.prepareScientistSkills(this.loadImage)])),
      this.collection.lineup.includes(BRAWLER_HERO) ? this.prepareBrawlerArt() : undefined,
      this.loadImage(STORY_ZOMBIES.researcher), this.loadImage(STORY_ZOMBIES.technician),
      this.loadImage(STORY_ZOMBIE_WALKS.researcher), this.loadImage(STORY_ZOMBIE_WALKS.technician),
    ]);
    this.art!.storyZombies = { researcher, technician };
    this.art!.storyZombieWalks = { researcher: researcherWalk, technician: technicianWalk };
    (this.art!.storyBodies ??= {})[2] = zombie;
    Object.assign(this.art!, { scientistWalk: walk, scientistKneel: kneel, scientistRescueWisp: wisp,
      scientistRift: { cast: riftCast, loop: riftLoop } });
  }

  resize(view: Viewport) {
    if (view.width < 1 || view.height < 1) return;
    this.releasePress();
    this.clearPulse();
    this.view = view;
    this.layout = battleLayout(view);
    const { w, h } = backingSize(view);
    if (this.options.surface.width !== w) this.options.surface.width = w;
    if (this.options.surface.height !== h) this.options.surface.height = h;
    this.controlsChanged();
    this.schedule();
  }

  previewPress(x: number, y: number) {
    const control = this.controls().find(item => contains(item.rect, { x, y }));
    if (!control || control.disabled || control.volume !== undefined) return;
    if (this.pressTimer !== undefined) clearTimeout(this.pressTimer);
    this.pressTimer = undefined;
    this.pressedRect = control.rect;
    this.pressedAction = control.action;
    this.schedule();
  }

  releasePress(linger = false) {
    if (this.pressTimer !== undefined) clearTimeout(this.pressTimer);
    this.pressTimer = undefined;
    if (!this.pressedRect) return;
    // Short taps can begin and end between frames; leave feedback visible briefly.
    if (linger && this.visible) {
      this.pressTimer = setTimeout(() => this.releasePress(), 110);
      this.schedule();
      return;
    }
    this.pressedRect = undefined;
    this.pressedAction = undefined;
    if (this.visible) this.schedule();
  }

  private clearPulse() {
    if (this.pulseTimer !== undefined) clearTimeout(this.pulseTimer);
    this.pulseTimer = undefined;
    this.pulse = undefined;
  }

  private flashProgression(action: 'refresh-heroes' | 'upgrade-lord') {
    const layout = this.managementLayout();
    if (!layout) return;
    this.clearPulse();
    const refresh = action === 'refresh-heroes';
    this.pulse = { rects: refresh ? layout.offerControls.map(control => control.rect) : [layout.faces[0]],
      color: refresh ? 'rgba(255,220,151,.85)' : 'rgba(255,213,102,.95)' };
    this.pulseTimer = setTimeout(() => {
      this.clearPulse();
      if (this.visible) this.schedule();
    }, refresh ? 150 : 180);
  }

  private drawInputFeedback(ctx: CanvasRenderingContext2D) {
    if (!this.pressedRect && !this.pulse) return;
    ctx.save();
    const rect = this.pressedRect;
    const stillVisible = rect && this.controls().some(control => control.action === this.pressedAction && !control.disabled &&
      control.rect.x === rect.x && control.rect.y === rect.y && control.rect.w === rect.w && control.rect.h === rect.h);
    if (rect && stillVisible && !(this.screen === 'login' && !this.settingsOpen && this.loginImages[1] &&
      this.loginImages[2] && this.loginImages[3] && (this.pressedAction === 'enter' || this.pressedAction === 'open-settings'))) {
      if (this.pressedAction === 'toggle-auto-battle') drawAutoBattlePressFeedback(ctx, rect);
      else {
        ctx.fillStyle = 'rgba(47,25,13,.17)';
        ctx.fillRect(rect.x + 2, rect.y + 2, Math.max(0, rect.w - 4), Math.max(0, rect.h - 4));
      }
    }
    if (this.pulse) {
      ctx.strokeStyle = this.pulse.color;
      ctx.lineWidth = 2;
      for (const r of this.pulse.rects) {
        if (r.w > 4 && r.h > 4) ctx.strokeRect(r.x + 2, r.y + 2, r.w - 4, r.h - 4);
      }
    }
    ctx.restore();
  }

  press(x: number, y: number) {
    const control = this.controls().find(candidate => contains(candidate.rect, { x, y }));
    if (control) {
      if (control.disabled) return;
      if (isVolumeAction(control.action)) this.dragVolume(control.action, x, true);
      else this.act(control.action);
      return;
    }
    const defense = this.defenseState;
    if ((!defense && this.screen !== 'versus') || this.options.artOnly || this.entranceTime !== undefined || this.pendingRound ||
        this.activeState.phase !== 'running' || this.managementLayout()?.offerControls.length) return;
    const { combat, debrisTime } = this.activeState;
    const shake = battleShake(combat, debrisTime);
    const point = this.layout.toWorld(x - shake.x, y - shake.y);
    const hero = heroAtPoint(combat.soldiers, point) ?? readyHeroUltimateAtPoint(combat.soldiers, point, this.art ?? {}, combat.elapsed);
    if (hero && combat.actHeroUltimate(hero.id)) {
      if (defense) defense.rangePreviewHeroId = undefined;
      this.schedule();
    } else if (!hero?.heroUltimate?.cast && defense?.inspectHeroRange(point)) this.schedule();
  }

  volumeAt(x: number, y: number): VolumeAction | undefined {
    const action = this.controls().find(control => control.volume !== undefined && contains(control.rect, { x, y }))?.action;
    return action && isVolumeAction(action) ? action : undefined;
  }

  dragVolume(action: VolumeAction, x: number, commit: boolean) {
    const rect = this.controls().find(control => control.action === action)?.rect;
    if (rect) this.setVolume(action, volumeFromX(rect, x), commit);
  }

  setVolume(action: Action, value: number, commit: boolean) {
    const channel = volumeChannel(action);
    const audio = this.options.audio;
    if (this.options.artOnly || this.screen !== 'login' || !this.settingsOpen || !channel || !audio) return;
    audio.setVolume(channel, value, commit);
    this.controlsChanged();
    this.schedule();
  }

  setVisible(visible: boolean) {
    this.visible = visible;
    this.options.audio?.setVisible(visible);
    this.previous = undefined;
    this.menuClock.pause();
    if (!visible) {
      this.releasePress();
      this.clearPulse();
      this.act('pause', false);
    }
    else this.schedule();
  }

  act(action: Action, fromInput = true) {
    if (!this.loginReady || this.options.artOnly || this.entranceTime !== undefined || this.pendingRound) return;
    const audio = this.options.audio;
    if (fromInput) audio?.activate();
    const feedback = (cue: UiCue) => { if (fromInput) audio?.playUi(cue); };
    if (this.screen === 'login') {
      const channel = toggleChannel(action);
      if (action === 'open-settings' && audio && !this.settingsOpen) {
        this.settingsOpen = true;
        audio.enter('settings');
        feedback('ui-open');
      } else if (action === 'close-settings' && this.settingsOpen) {
        this.settingsOpen = false;
        audio?.save();
        audio?.enter('login');
        feedback('ui-close');
      } else if (this.settingsOpen && channel && audio) {
        audio.toggle(channel);
        feedback('ui-click');
      } else if (action === 'enter' && !this.settingsOpen) {
        this.screen = 'menu';
        this.previous = undefined;
        this.warmMenuArt();
        audio?.enter('menu');
        feedback('ui-click');
        if (!this.backgrounds.ready) void this.preloadBattle().catch(() => {});
      } else return;
      this.controlsChanged();
      this.schedule();
      return;
    }
    if (this.screen === 'portal') {
      if (this.portal?.revisits && action === 'story-random') { feedback('ui-open'); this.openPortal(); }
      else if (this.portal?.revisits && action.startsWith('story-visit:')) {
        const episode = this.portal.revisits.find(item => `story-visit:${item.id}` === action);
        if (episode) { feedback('ui-open'); this.openPortal(episode); }
      }
      else if (action === 'retry-portal' && this.portal?.failed) { feedback('ui-click'); this.openPortal(this.portal.episode); }
      else if (action === 'close-portal') {
        this.portal = undefined;
        this.screen = 'menu';
        this.previous = undefined;
        feedback('ui-close');
        this.controlsChanged();
        this.schedule();
      }
      return;
    }
    if (this.screen === 'heroes') {
      if (action === 'close-heroes') {
        this.screen = 'menu';
        feedback('ui-close');
      } else if (action === 'retry-hero-portraits') {
        if (this.portraitStatus !== 'failed') return;
        this.warmCollectionPortraits();
        feedback('ui-click');
      } else if (action.startsWith('lineup:')) {
        const hero = ALL_HEROES.find(id => `lineup:${id}` === action);
        if (!hero) return;
        const edit = this.collection.toggle(hero);
        if (edit === 'locked') return;
        if (edit === 'changed') {
          this.collectionMessage = this.saveCollection() ? '出阵名单已保存' : '存储不可用，仅本次有效';
          // Never rewrite a running match. Editing is only reachable from the menu.
          this.state = this.makeVersusState();
          this.challenge = undefined;
        } else this.collectionMessage = edit === 'min' ? '至少保留 1 名出阵英雄' : '出阵已满，请先移除一名英雄';
        feedback('ui-click');
      } else return;
      this.controlsChanged();
      this.schedule();
      return;
    }
    if (this.screen === 'menu') {
      if (this.pendingMode) return;
      if (action === 'mode-heroes') {
        this.screen = 'heroes';
        this.modeStatus = this.collectionMessage = undefined;
        this.warmCollectionPortraits();
        feedback('ui-open');
        this.controlsChanged();
        this.schedule();
        return;
      }
      if (action === 'mode-story') { this.modeStatus = undefined; feedback('ui-open'); this.openStory(); return; }
      if (action !== 'mode-versus' && action !== 'mode-challenge') return;
      feedback('ui-click');
      const screen = action === 'mode-versus' ? 'versus' : 'challenge';
      const needsBrawler = this.collection.lineup.includes(BRAWLER_HERO) && !this.art?.brawlerStills;
      if (this.art && this.backgrounds.ready && !needsBrawler) { this.enterMode(screen); return; }
      this.pendingMode = screen;
      this.modeStatus = '正在加载战场资源…';
      this.controlsChanged();
      this.schedule();
      const battle = this.preloadBattle();
      const prepared = needsBrawler ? Promise.all([battle, this.prepareBrawlerArt()]) : battle;
      void prepared.then(() => this.enterMode(screen), () => {
        this.pendingMode = undefined;
        this.modeStatus = '战场加载失败，请点击模式重试';
        if (this.options.progressiveArt) this.warmIntroArt();
        this.controlsChanged();
        this.schedule();
      });
      return;
    }
    if (action === 'back-modes' && this.controls().some(control => control.action === action)) {
      this.activeState.action('reset');
      this.screen = 'menu';
      if (this.options.progressiveArt) this.warmIntroArt();
      this.previous = undefined;
      audio?.enter('menu');
      feedback('ui-close');
      this.controlsChanged();
      this.schedule();
      return;
    }
    const state = this.activeState;
    const phase = state.phase;
    if (fromInput && phase === 'running' && state.combat.progression?.cards.length &&
        !this.controls().some(control => control.action === action && !control.disabled)) return;
    // A story episode owns its terrain even after retry/reset.
    const newRound = this.screen !== 'story' && ((action === 'retry' && !!state.combat.result) ||
      (action === 'start' && phase === 'ready' && this.newBackgroundOnStart));
    if (newRound && !this.backgrounds.ready) {
      this.pendingRound = action;
      feedback('ui-click');
      this.controlsChanged();
      this.schedule();
      void this.backgrounds.prepare().then(() => {
        this.pendingRound = undefined;
        this.act(action, false);
      });
      return;
    }
    const cardIndex = fromInput ? HERO_CARD_ACTIONS.findIndex(item => item === action) : -1;
    const card = cardIndex >= 0 ? state.combat.progression?.cards[cardIndex] : undefined;
    let changed: boolean;
    if (action === 'toggle-auto-battle' && phase === 'running' && state.combat.progression) {
      state.combat.autoBattle = !state.combat.autoBattle;
      changed = true;
    } else if (state instanceof ChallengeState) changed = state.action(action);
    else {
      const selected = state.selectedSlot;
      const applied = state.action(action);
      changed = applied === true || phase !== state.phase || selected !== state.selectedSlot;
    }
    if (changed) {
      if (newRound) this.applyBackground();
      if (action === 'reset') this.newBackgroundOnStart = true;
      if (phase !== state.phase) {
        this.previous = undefined;
        audio?.enter(state.phase);
      }
      if (phase !== state.phase || card) this.clearPulse();
      const cue: UiCue = action === 'refresh-heroes' ? 'ui-refresh'
        : action === 'upgrade-lord' || card?.kind === 'upgrade' ? 'ui-upgrade'
        : action === 'pause' || action === 'arrange' ? 'ui-open'
        : action === 'resume' || action === 'confirm' || action.startsWith('order-') ? 'ui-close' : 'ui-click';
      feedback(cue);
      if (fromInput && (action === 'refresh-heroes' || action === 'upgrade-lord')) this.flashProgression(action);
      this.controlsChanged();
      this.schedule();
    }
  }

  private get defenseState() { return this.screen === 'story' ? this.story : this.screen === 'challenge' ? this.challenge : undefined; }
  private get activeState() { return this.defenseState ?? this.state; }

  private controls() {
    if (!this.loginReady || this.options.artOnly || this.entranceTime !== undefined || this.pendingRound) return [];
    if (this.screen === 'login') return loginLayout(this.view, this.options.audio?.settings, this.settingsOpen).controls;
    if (this.screen === 'menu') return modeLayout(this.view).map(control => ({ ...control, disabled: !!this.pendingMode }));
    if (this.screen === 'portal') return portalControls(this.view, this.portal!.failed, this.portal!.revisits);
    if (this.screen === 'heroes') return heroesLayout(this.view, this.collection, this.portraitStatus).controls;
    const management = this.managementLayout();
    if (management?.offerControls.length) return management.controls;
    return [...this.battleControls(), ...(management?.controls ?? []).map(control => control.action === 'toggle-auto-battle'
      ? { ...control, pressed: this.activeState.combat.autoBattle } : control)];
  }

  private managementLayout() {
    const state = this.activeState;
    return progressionLayout(this.view, this.layout, state.phase, state.combat.progression);
  }

  private battleControls() {
    if (this.defenseState) return challengeLayout(this.view, this.defenseState, this.layout).controls;
    const lineup = this.state.phase === 'arranging' ? {
      names: this.state.alliedGenerals.map(unit => unit.hero ? `${HERO_NAMES[unit.hero]}，${TROOP_NAMES[unit.troop]}` : TROOP_NAMES[unit.troop]),
      selected: this.state.selectedSlot,
    } : undefined;
    return this.layout.controls(this.state.phase, lineup, this.state.canArrange);
  }

  private controlsChanged() {
    const { screen } = this;
    const phase = this.entranceTime !== undefined ? 'intro'
      : !this.options.artOnly && (screen === 'login' || screen === 'menu' || screen === 'portal' || screen === 'heroes') ? screen : this.activeState.phase;
    this.options.onControls?.(this.controls(), phase);
  }

  private schedule(force = true) {
    this.redrawRequested ||= force;
    if (this.frameQueued) return;
    this.frameQueued = true;
    this.options.requestFrame(this.render);
  }

  private render = (time: number) => {
    this.frameQueued = false;
    const { context: ctx, surface, artOnly } = this.options;
    const state = this.activeState;
    const before = state.phase;
    const audio = this.options.audio;
    const forced = this.redrawRequested;
    this.redrawRequested = false;
    const now = () => typeof performance !== 'undefined' ? performance.now() : Date.now();
    const began = now();
    const setViewTransform = () => ctx.setTransform(surface.width / this.view.width, 0, 0, surface.height / this.view.height, 0, 0);
    if (this.screen !== 'menu') this.menuClock.pause();
    if (this.screen === 'login' && !artOnly) {
      setViewTransform();
      const loginPressed = !this.settingsOpen && (this.pressedAction === 'enter' || this.pressedAction === 'open-settings') ? this.pressedAction : undefined;
      drawLogin(ctx, this.view, this.loginImages[1], [this.loginImages[2], this.loginImages[3]], loginPressed);
      if (this.loginReady) drawLoginControls(ctx, this.view, loginLayout(this.view, audio?.settings, this.settingsOpen),
        !!(this.loginImages[1] && this.loginImages[2] && this.loginImages[3]));
      this.drawInputFeedback(ctx);
      return;
    }
    if (this.screen === 'menu') {
      const sceneArt: MenuSceneArt = {
        lord: this.art?.['lord-player'] ?? this.menuArt.lord,
        lordPoses: this.art?.[LORD_ATTACK_ATLAS] ?? this.menuArt.lordPoses,
        guan: this.art?.heroAttacks?.['hero-guan-yu']?.image ?? this.menuArt.guan,
        zhang: this.art?.heroAttacks?.['hero-zhang-fei']?.image ?? this.menuArt.zhang,
      };
      const background = this.loginImages[0];
      const animate = this.visible && !!background && (!!sceneArt.lord || (!!sceneArt.guan && !!sceneArt.zhang)) && !this.options.reduceMenuMotion?.();
      if (!animate) this.menuClock.pause();
      if (!animate || this.menuClock.update(time, forced)) {
        setViewTransform();
        drawModes(ctx, this.view, background, this.controls(), 1, background ? () => {
          drawMenuScene(ctx, this.view, sceneArt, this.menuClock.seconds, animate);
        } : undefined);
        if (this.modeStatus) {
          const { statusX, statusY } = modeMenuLayout(this.view);
          text(ctx, this.modeStatus, statusX, statusY, 13, '#fff0d2', true);
        }
        this.drawInputFeedback(ctx);
      }
      if (animate) this.schedule(false);
      return;
    }
    if (this.screen === 'heroes') {
      setViewTransform();
      drawHeroes(ctx, this.view, this.loginImages[0], this.art ?? this.heroPortraits,
        this.collection, this.portraitStatus, this.collectionMessage, { ...this.collectionAtlases, ...this.art?.heroAttacks });
      this.drawInputFeedback(ctx);
      return;
    }
    let dt = this.previous === undefined ? 0 : Math.max(0, (time - this.previous) / 1000);
    if (this.screen === 'portal') {
      const portal = this.portal!;
      const animate = !portal.failed && !portal.revisits && !!this.loginImages[0] && this.visible;
      const beforePortal = portal.seconds;
      if (animate) portal.seconds += Math.min(dt, .10);
      if (animate && [1.05, 2.1].some(at => beforePortal < at && portal.seconds >= at)) audio?.playPortalThunder?.();
      const pose = portalPose(portal.seconds);
      if (animate && pose.done && portal.terrain) {
        portal.departureStartedAt ??= portal.seconds;
        if (portal.seconds - portal.departureStartedAt + 1e-8 >= PORTAL_DEPARTURE) { this.enterMode('story'); return; }
      }
      this.previous = animate && (!pose.done || !!portal.terrain) ? time : undefined;
      setViewTransform();
      drawPortalScene(ctx, this.view, portal, this.loginImages[0]);
      if (portal.departureStartedAt !== undefined) {
        const progress = Math.min(1, (portal.seconds - portal.departureStartedAt) / PORTAL_DEPARTURE);
        drawPortalFade(ctx, this.view, progress * progress * (3 - 2 * progress));
      }
      this.drawInputFeedback(ctx);
      if (this.previous !== undefined) this.schedule(false);
      return;
    }
    if (this.entranceTime !== undefined) {
      const elapsed = this.entranceTime + (this.visible ? Math.min(dt, .25) : 0);
      if (elapsed + 1e-9 < BATTLE_INTRO.end) {
        this.entranceTime = elapsed;
        this.previous = this.visible ? time : undefined;
        // Composite cart and banner on every display callback. The live battle's
        // adaptive cap must not drop frames from these short entrance animations.
        if (this.visible) {
          setViewTransform();
          drawBattleIntro(ctx, this.art ?? {}, this.layout, this.view, !!state.combat.carts.enemy, elapsed);
          if (this.portalHandoff) {
            const opacity = portalHandoffOpacity(elapsed);
            if (opacity > 0) drawPortalFade(ctx, this.view, opacity);
            else this.portalHandoff = undefined;
          }
          this.schedule(false);
        }
        return;
      }
      // Draw the live field on this frame with the same cart phase, but don't spend a combat tick yet.
      this.animationTime = introCartMotionTime(elapsed);
      this.entranceTime = undefined;
      this.portalHandoff = undefined;
      state.action('start');
      dt = 0;
    }
    const beforeElapsed = state.elapsed;
    const beforeCoins = state.combat.progression?.coins;
    const beforeRefresh = state.combat.progression?.canRefresh;
    state.advance(dt);
    if (before === 'running') this.streamAttacks?.(state.combat.soldiers);
    if (audio?.effectsActive && before === 'running') audio.playFrame(combatCues(state.combat, beforeElapsed, this.audioCues));
    const idleAnimation = state.phase === 'ready' || state.phase === 'arranging';
    if (idleAnimation || state.phase === 'running') this.animationTime += Math.min(dt, .25);
    const continuing = state.animating || idleAnimation;
    const finished = this.previous !== undefined && !continuing;
    this.previous = continuing ? time : undefined;
    // Clock and input still advance on skipped paints. Otherwise the next paint has to
    // catch up several ticks and their bursts at once, making skill spikes worse.
    const forcePaint = forced || finished || before !== state.phase;
    if (forcePaint || this.pacer.due(time, idleAnimation)) {
      if (this.options.hitStampBudget !== undefined) beginHitStampFrame(ctx, this.options.hitStampBudget);
      setViewTransform();
      const art = this.art ?? {};
      const challenge = state instanceof ChallengeState ? state : undefined;
      const fieldOffset = drawField(ctx, art, state, this.layout, this.view, this.animationTime,
        !artOnly && this.art ? drawCartPopups => {
          if (challenge) drawChallengeHud(ctx, art, this.view, challenge, challengeLayout(this.view, challenge, this.layout), drawCartPopups);
          else drawHud(ctx, art, this.layout, this.view, this.state, this.battleControls(), drawCartPopups);
        } : undefined);
      if (!artOnly && this.art) {
        const management = this.managementLayout();
        const progression = state.combat.progression;
        if (management && progression) {
          drawProgressionHud(ctx, art, this.view, progression, management, state.combat.autoBattle, state.elapsed);
          if (!management.offerControls.length && progression.slotUnlocks.length)
            drawSlotUnlockOverlay(ctx, art, progression.slotUnlocks, state.elapsed, this.layout, this.view, management.faces[0], fieldOffset);
        }
        if (this.pendingRound) text(ctx, '正在加载战场背景…', this.view.width / 2, this.layout.panel.y - 18, 16, '#fff0d2', true);
      }
      this.drawInputFeedback(ctx);
      const drawn = now();
      this.pacer.painted(time, drawn - began, idleAnimation, forcePaint);
    }
    if (before !== state.phase) {
      audio?.enter(state.phase);
      this.controlsChanged();
    } else if (beforeCoins !== state.combat.progression?.coins || beforeRefresh !== state.combat.progression?.canRefresh) this.controlsChanged();
    if (this.visible && continuing) this.schedule(false);
  };
}
