import { BattleAudio } from '../battle/audio/audio.ts';
import type { AudioBus, AudioVoice } from '../battle/audio/audio.ts';
import { AUDIO_SETTINGS_KEY, LEGACY_MUTE_KEY, restoreAudioSettings } from '../battle/audio/settings.ts';
import { AUDIO_SAMPLE_RATE, copyWavSamples } from './game-wav.ts';
import { audioPath } from '../resources.ts';

type AudioRuntime = {
  AudioContext?: typeof AudioContext;
  webkitAudioContext?: typeof AudioContext;
  AudioBuffer?: typeof AudioBuffer;
  OfflineAudioContext?: typeof OfflineAudioContext;
  webkitOfflineAudioContext?: typeof OfflineAudioContext;
  localStorage?: Storage;
};

export function createWebAudio(host: AudioRuntime = globalThis, { requireTrustedGesture = false } = {}) {
  const buffers = new Map<string, AudioBuffer>();
  const Context = host.AudioContext ?? host.webkitAudioContext;
  let context: AudioContext | undefined;
  let offline: OfflineAudioContext | undefined;
  let unlocking = false;
  let trustedGesture = false;
  let settings = restoreAudioSettings();
  try { settings = restoreAudioSettings(host.localStorage?.getItem(AUDIO_SETTINGS_KEY), host.localStorage?.getItem(LEGACY_MUTE_KEY) === '1'); }
  catch { /* Local files may disallow storage. */ }

  const unlock = () => {
    if (!Context || (requireTrustedGesture && !trustedGesture)) return;
    try {
      context ??= new Context();
      if (context.state !== 'running' && !unlocking) {
        unlocking = true;
        void context.resume().catch(() => {}).finally(() => { unlocking = false; });
      }
    } catch { unlocking = false; /* Remain silent if this WebView forbids playback. */ }
  };

  function createEffectVoice(): AudioVoice {
    let gain: GainNode | undefined;
    const nodes = new Set<AudioBufferSourceNode>();
    const stop = () => {
      for (const node of nodes) {
        node.onended = null;
        try { node.stop(); } catch { /* Finished already. */ }
        node.disconnect();
      }
      nodes.clear();
    };
    return {
      start(path, _loop, volume, delayMs = 0) {
        const buffer = buffers.get(path);
        // 250 ms maximum game catch-up = 15 scheduled contacts plus the short playing tails.
        // Never allocate buffers or queue across a paused/suspended audio device.
        if (context?.state !== 'running' || !buffer || nodes.size >= 20 || delayMs > 280) return;
        let node: AudioBufferSourceNode | undefined;
        try {
          if (!gain) { gain = context.createGain(); gain.connect(context.destination); }
          gain.gain.value = volume;
          node = context.createBufferSource();
          node.buffer = buffer;
          node.connect(gain);
          const source = node;
          node.onended = () => { nodes.delete(source); source.disconnect(); };
          nodes.add(node);
          node.start(context.currentTime + delayMs / 1000);
        } catch {
          if (node) { nodes.delete(node); node.disconnect(); }
        }
      },
      setVolume(volume) { if (gain) gain.gain.value = volume; },
      pause: stop,
      stop,
      resume() {},
    };
  }

  function createVoice(bus: AudioBus): AudioVoice {
    if (bus !== 'music') return createEffectVoice();
    let gain: GainNode | undefined;
    let source: AudioBufferSourceNode | undefined;
    let buffer: AudioBuffer | undefined;
    let volume = 0, startedAt = 0, offset = 0;
    let loop = false;
    const release = () => {
      if (!source) return;
      source.onended = null;
      try { source.stop(); } catch { /* Already ended. */ }
      source.disconnect();
      source = undefined;
    };
    const resume = () => {
      if (!context || !buffer || source || (!loop && context.state !== 'running')) return;
      try {
        if (!gain) { gain = context.createGain(); gain.connect(context.destination); }
        gain.gain.value = volume;
        const node = context.createBufferSource();
        node.buffer = buffer;
        node.loop = loop;
        node.connect(gain);
        source = node;
        node.onended = () => {
          node.disconnect();
          if (source === node) source = undefined;
        };
        startedAt = context.currentTime;
        node.start(0, offset);
      } catch { release(); }
    };
    return {
      start(path, repeat, level) {
        release();
        buffer = buffers.get(path);
        offset = 0; loop = repeat; volume = level;
        resume();
      },
      setVolume(level) { volume = level; if (gain) gain.gain.value = level; },
      pause() {
        if (loop && buffer && source && context) offset = (offset + context.currentTime - startedAt) % buffer.duration;
        release();
      },
      resume,
      stop() { release(); offset = 0; buffer = undefined; },
    };
  }

  const audio = new BattleAudio({
    createVoice, settings, unlock, musicReady: path => !!context && buffers.has(path), now: () => performance.now(),
    saveSettings(value) { try { host.localStorage?.setItem(AUDIO_SETTINGS_KEY, JSON.stringify(value)); } catch { /* Session only. */ } },
  });
  return {
    audio,
    withGesture<T>(event: Pick<Event, 'isTrusted'>, action: () => T): T {
      const previous = trustedGesture;
      trustedGesture = event.isTrusted;
      try { return action(); } finally { trustedGesture = previous; }
    },
    prepare(path: string, pcm: DataView) {
      if (!Context) return;
      const length = pcm.byteLength / 2;
      let buffer: AudioBuffer;
      if (host.AudioBuffer) buffer = new host.AudioBuffer({ numberOfChannels: 1, length, sampleRate: AUDIO_SAMPLE_RATE });
      else {
        const Offline = host.OfflineAudioContext ?? host.webkitOfflineAudioContext;
        if (!Offline) return;
        offline ??= new Offline(1, 1, AUDIO_SAMPLE_RATE);
        buffer = offline.createBuffer(1, length, AUDIO_SAMPLE_RATE);
      }
      copyWavSamples(pcm, buffer.getChannelData(0));
      buffers.set(path, buffer);
      if (path === audioPath('camp') || path === audioPath('battle')) audio.musicResourceReady();
    },
    finishPreload() { offline = undefined; },
  };
}
