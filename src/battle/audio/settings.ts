export const AUDIO_SETTINGS_KEY = 'xiaobing-sanguo:audio-settings';
export const LEGACY_MUTE_KEY = 'xiaobing-sanguo:sound-muted';
export type AudioChannel = 'music' | 'effects';
export type ChannelSettings = Readonly<{ enabled: boolean; volume: number }>;
export type AudioSettings = Readonly<Record<AudioChannel, ChannelSettings>>;

export const clampVolume = (volume: number) => Math.max(0, Math.min(100, Math.round(volume)));

export function restoreAudioSettings(saved?: unknown, legacyMuted = false): AudioSettings {
  if (typeof saved === 'string') {
    try { saved = JSON.parse(saved); } catch { saved = undefined; }
  }
  const source = saved && typeof saved === 'object' ? saved as Partial<Record<AudioChannel, unknown>> : {};
  const read = (key: AudioChannel): ChannelSettings => {
    const channel = source[key];
    const values = channel && typeof channel === 'object' ? channel as Partial<ChannelSettings> : {};
    return {
      enabled: typeof values.enabled === 'boolean' ? values.enabled : !legacyMuted,
      volume: typeof values.volume === 'number' && Number.isFinite(values.volume) ? clampVolume(values.volume) : 100,
    };
  };
  return { music: read('music'), effects: read('effects') };
}
