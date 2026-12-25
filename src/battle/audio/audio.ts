import { audioBank as bank, audioPath } from '../../resources.ts';
import type { TimedCue } from './combat-cues.ts';
import type { Phase } from '../layout.ts';
import { clampVolume, restoreAudioSettings } from './settings.ts';
import type { AudioChannel, AudioSettings } from './settings.ts';

type Track = 'camp' | 'battle';
export type UiCue = Extract<keyof typeof bank, `ui-${string}`>;
export type Cue = Exclude<keyof typeof bank, Track | UiCue>;
export type AudioPhase = Phase | 'login' | 'settings' | 'menu';
export type AudioBus = 'music' | 'skill' | 'hit' | 'cannon' | 'blast' | 'ui';
type EffectBus = Exclude<AudioBus, 'music' | 'ui'>;
export type AudioVoice = {
  start(path: string, loop: boolean, volume: number, delayMs?: number): void;
  setVolume(volume: number): void;
  resume(): void;
  pause(): void;
  stop(): void;
};

type Options = {
  createVoice: (bus: AudioBus) => AudioVoice;
  unlock?: () => void;
  /** Optional platform readiness gate; absent on native audio. */
  musicReady?: (path: string) => boolean;
  settings?: AudioSettings;
  saveSettings?: (settings: AudioSettings) => void;
  now?: () => number;
};

const UI_GAIN: Record<UiCue, number> = { 'ui-click': .18, 'ui-open': .20, 'ui-close': .20, 'ui-refresh': .23, 'ui-upgrade': .24 };
const MUSIC_GAIN: Record<Track, number> = { camp: .28, battle: .25 };
const EFFECTS: Record<EffectBus, readonly [gain: number, gapMs: number]> = {
  skill: [.30, 240], hit: [.22, 0], cannon: [.29, 110], blast: [.30, 170],
};
function effectBus(cue: Cue): EffectBus {
  return cue === 'hero-hit' ? 'hit' : cue === 'cannon-fire' ? 'cannon' : cue === 'cannon-blast' ? 'blast' : 'skill';
}
type Slot = { voice: AudioVoice; availableAt: number; gain: number };

export class BattleAudio {
  private phase: AudioPhase = 'login';
  private active = false;
  private visible = true;
  private music?: AudioVoice;
  private musicTrack?: Track;
  private musicPlaying = false;
  private readonly slots: Partial<Record<EffectBus, Slot>> = {};
  private effectClock?: number;
  private ui?: { voice: AudioVoice; cue?: UiCue; at: number };
  private readonly options: Options;
  private preferences: AudioSettings;

  constructor(options: Options) {
    this.options = options;
    this.preferences = restoreAudioSettings(options.settings);
  }

  get settings() { return this.preferences; }
  get effectsActive() { return this.active && this.visible && this.phase === 'running' && this.level('effects') > 0; }

  private level(channel: AudioChannel) {
    const { enabled, volume } = this.preferences[channel];
    return enabled ? volume / 100 : 0;
  }

  activate() {
    if (this.level('music') || this.level('effects')) this.options.unlock?.();
    this.active = true;
    // The first valid gesture may occur after a track became available.
    this.syncMusic();
  }

  toggle(channel: AudioChannel) {
    const previous = this.preferences[channel];
    this.preferences = { ...this.preferences, [channel]: { ...previous, enabled: !previous.enabled } };
    if (this.active && this.level(channel)) this.options.unlock?.();
    this.applyChannel(channel);
    this.save();
  }

  setVolume(channel: AudioChannel, raw: number, commit = true) {
    if (!Number.isFinite(raw)) return;
    const volume = clampVolume(raw);
    const previous = this.preferences[channel];
    if (previous.volume !== volume) {
      this.preferences = { ...this.preferences, [channel]: { ...previous, volume } };
      if (this.active && this.level(channel) && previous.volume === 0) this.options.unlock?.();
      this.applyChannel(channel);
    }
    if (commit) this.save();
  }

  save() { this.options.saveSettings?.(this.preferences); }

  private applyChannel(channel: AudioChannel) {
    if (channel === 'music') { this.syncMusic(); return; }
    const level = this.level('effects');
    if (level === 0) { this.stopEffects(); this.stopUi(); }
    else {
      for (const slot of Object.values(this.slots)) slot.voice.setVolume(slot.gain * level);
      if (this.ui?.cue) this.ui.voice.setVolume(UI_GAIN[this.ui.cue] * level);
    }
  }

  setVisible(visible: boolean) {
    if (this.visible === visible) return;
    this.visible = visible;
    if (!visible) { this.stopEffects(); this.stopUi(); }
    this.syncMusic();
  }

  enter(phase: AudioPhase) {
    if (phase === this.phase) return;
    this.phase = phase;
    if (phase !== 'running' && phase !== 'won' && phase !== 'lost' && phase !== 'draw') this.stopEffects();
    this.syncMusic();
  }

  /** Only input completion calls this. A separate single voice never queues or steals combat cues. */
  playUi(cue: UiCue) {
    const level = this.level('effects');
    if (!this.active || !this.visible || !level) return;
    const now = (this.options.now ?? Date.now)();
    const ui = this.ui ??= { voice: this.options.createVoice('ui'), at: -Infinity };
    if (now - ui.at < 75 && (cue === ui.cue || cue === 'ui-click')) return;
    ui.at = now;
    ui.cue = cue;
    ui.voice.stop();
    ui.voice.start(audioPath(cue), false, UI_GAIN[cue] * level);
  }

  /** A short preloaded cue for the story machine; shares the existing effect voice. */
  playPortalThunder() {
    const level = this.level('effects');
    if (!this.active || !this.visible || !level) return;
    const slot = this.slots.skill ??= { voice: this.options.createVoice('skill'), availableAt: -Infinity, gain: 0 };
    slot.gain = .24;
    slot.voice.start(audioPath('skill-thunder'), false, slot.gain * level);
  }

  playFrame(cues: readonly TimedCue[]) {
    if (!this.effectsActive || !cues.length) return;
    const now = (this.options.now ?? Date.now)();
    const firstSimMs = cues[0].at * 1000;
    // Rebase when gameplay fell behind wall time; preserve real spacing inside a catch-up frame.
    if (this.effectClock === undefined || this.effectClock + firstSimMs < now) this.effectClock = now - firstSimMs;
    const level = this.level('effects');
    for (const { at, cue } of cues) {
      const playAt = this.effectClock + at * 1000;
      const bus = effectBus(cue);
      const slot = this.slots[bus] ??= { voice: this.options.createVoice(bus), availableAt: -Infinity, gain: 0 };
      if (playAt + 1e-5 < slot.availableAt) continue;
      const [gain, gap] = EFFECTS[bus];
      slot.gain = gain;
      slot.voice.start(audioPath(cue), false, gain * level, Math.max(0, playAt - now));
      slot.availableAt = playAt + gap;
    }
  }

  private syncMusic() {
    const track = this.phase === 'login' || this.phase === 'settings' || this.phase === 'menu' || this.phase === 'ready' || this.phase === 'arranging' ? 'camp' :
      this.phase === 'running' || this.phase === 'paused' || this.phase === 'tactics' ? 'battle' : undefined;
    const level = this.level('music');
    if (this.musicTrack !== track) {
      this.music?.stop();
      this.musicTrack = undefined;
      this.musicPlaying = false;
    }
    if (!track || !this.active || !this.visible || this.phase === 'paused' || this.phase === 'tactics' || level === 0 ||
        (this.options.musicReady && !this.options.musicReady(audioPath(track)))) {
      if (this.musicPlaying) this.music?.pause();
      this.musicPlaying = false;
      return;
    }
    this.music ??= this.options.createVoice('music');
    const gain = MUSIC_GAIN[track] * level;
    if (this.musicTrack === track) {
      this.music.setVolume(gain);
      if (!this.musicPlaying) this.music.resume();
    } else this.music.start(audioPath(track), true, gain);
    this.musicTrack = track;
    this.musicPlaying = true;
  }

  /** Web-only readiness notification; does not restart a track already playing. */
  musicResourceReady() { this.syncMusic(); }

  private stopUi() {
    if (!this.ui) return;
    this.ui.voice.stop();
    this.ui.at = -Infinity;
    this.ui.cue = undefined;
  }

  private stopEffects() {
    this.effectClock = undefined;
    for (const slot of Object.values(this.slots)) {
      slot.voice.stop();
      slot.availableAt = -Infinity;
    }
  }
}
