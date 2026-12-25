import { BattleAudio } from '../battle/audio/audio.ts';
import { AUDIO_SETTINGS_KEY, LEGACY_MUTE_KEY, restoreAudioSettings } from '../battle/audio/settings.ts';

export type InnerAudio = {
  src: string;
  loop: boolean;
  volume: number;
  play(): void;
  pause(): void;
  stop(): void;
};

type AudioApi = {
  createInnerAudioContext?(): InnerAudio;
  getStorageSync?(key: string): unknown;
  setStorageSync?(key: string, value: unknown): void;
};

export function createWechatAudio(api: AudioApi) {
  if (!api.createInnerAudioContext) return undefined;
  let settings = restoreAudioSettings();
  try { settings = restoreAudioSettings(api.getStorageSync?.(AUDIO_SETTINGS_KEY), api.getStorageSync?.(LEGACY_MUTE_KEY) === true); }
  catch { /* Storage can be disabled. */ }
  const players = new Map<string, InnerAudio | undefined>();
  const usePlayer = (path: string, loop: boolean) => {
    if (!players.has(path)) {
      players.set(path, undefined);
      try {
        const player = api.createInnerAudioContext!();
        player.src = path;
        player.loop = loop;
        players.set(path, player);
      } catch { /* No retry in the battle loop. */ }
    }
    return players.get(path);
  };
  const safe = (call: () => void) => { try { call(); } catch { /* Native playback is optional. */ } };
  return new BattleAudio({
    settings,
    saveSettings(value) { try { api.setStorageSync?.(AUDIO_SETTINGS_KEY, value); } catch { /* Use the session preference. */ } },
    createVoice() {
      let current: InnerAudio | undefined;
      let volume = 0;
      const timers = new Set<ReturnType<typeof setTimeout>>();
      function stop() {
        for (const timer of timers) clearTimeout(timer);
        timers.clear();
        safe(() => current?.stop());
        current = undefined;
      }
      return {
        start(path, loop, level, delayMs = 0) {
          volume = level;
          const play = () => {
            safe(() => current?.stop());
            current = usePlayer(path, loop);
            const player = current;
            if (player) safe(() => { player.volume = volume; player.play(); });
          };
          if (delayMs < 1) play();
          else if (delayMs <= 280 && timers.size < 16) {
            const timer = setTimeout(() => { timers.delete(timer); play(); }, delayMs);
            timers.add(timer);
          }
        },
        setVolume(level) { volume = level; if (current) safe(() => { current!.volume = level; }); },
        pause: () => safe(() => current?.pause()),
        resume: () => safe(() => current?.play()),
        stop,
      };
    },
  });
}
