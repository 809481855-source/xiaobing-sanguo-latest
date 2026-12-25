import assert from 'node:assert/strict';
import test from 'node:test';
import { createWebAudio } from '../src/platform/web-audio.ts';
import { copyWavSamples, readGameWav } from '../src/platform/game-wav.ts';
import { audioPath } from '../src/resources.ts';

const pcm = new DataView(new ArrayBuffer(8));
pcm.setInt16(0, -32768, true);
pcm.setInt16(2, 16384, true);

test('PCM sample copy preserves sign and endianness and rejects malformed WAV', () => {
  const out = new Float32Array(4);
  copyWavSamples(pcm, out);
  assert.deepEqual([...out], [-1, .5, 0, 0]);
  assert.throws(() => readGameWav(new ArrayBuffer(52), 4), /Invalid game WAV/);
  assert.throws(() => readGameWav(new ArrayBuffer(3), 4), /Invalid game WAV/);
});

test('web prepares buffers before gesture, uses one context, and stops or resumes only intended voices', async () => {
  let made = 0, gains = 0, unlocks = 0, buffers = 0, active = 0, peak = 0;
  let time = 0;
  const played: { loop: boolean; offset: number; at: number; data: number[] }[] = [];
  class Buffer {
    duration = 4;
    samples: Float32Array;
    constructor(opts: AudioBufferOptions) { buffers++; assert.equal(opts.sampleRate, 22050); this.samples = new Float32Array(opts.length); }
    getChannelData() { return this.samples; }
  }
  class Context {
    state = 'suspended';
    destination = {};
    get currentTime() { return time; }
    constructor() { made++; }
    async resume() { unlocks++; this.state = 'running'; }
    createGain() { gains++; return { gain: { value: 0 }, connect() {} }; }
    createBufferSource() {
      let playing = false;
      return {
        loop: false,
        buffer: undefined as Buffer | undefined,
        onended: null,
        connect() {}, disconnect() {},
        start(at: number, offset = 0) {
          playing = true; peak = Math.max(peak, ++active);
          played.push({ loop: this.loop, offset, at, data: [...this.buffer!.samples] });
        },
        stop() { if (playing) active--; playing = false; },
      };
    }
  }
  const host = { AudioContext: Context as unknown as typeof AudioContext, AudioBuffer: Buffer as unknown as typeof AudioBuffer };
  const { audio, prepare } = createWebAudio(host);
  for (const key of ['camp', 'battle', 'skill-twin', 'hero-hit'] as const) prepare(audioPath(key), pcm);
  assert.equal(made, 0);
  assert.equal(buffers, 4);
  audio.activate();
  audio.enter('menu');
  audio.enter('running');
  audio.playFrame([{ at: 1, cue: 'skill-twin' }, { at: 1, cue: 'hero-hit' }, { at: 1.06, cue: 'hero-hit' }]);
  assert.equal(active, 4);
  assert.equal(peak, 4);
  assert.ok(Math.abs(played.at(-1)!.at - played.at(-2)!.at - .06) < 1e-6);
  assert.equal(made, 1);
  assert.equal(gains, 3);
  assert.deepEqual(played.map(x => x.loop), [true, true, false, false, false]);
  assert.ok(played.every(x => x.data[0] === -1));
  time = 1.5;
  audio.setVisible(false);
  assert.equal(active, 0);
  audio.setVisible(true);
  audio.activate();
  assert.equal(active, 1);
  assert.equal(played.at(-1)?.offset, 1.5);
  assert.equal(buffers, 4);
  assert.equal(gains, 3);
  assert.equal(unlocks, 1);
  audio.enter('won');
  assert.equal(active, 0);
});

test('absent Web Audio output is silent without media-element fallback', () => {
  const { audio, prepare } = createWebAudio({});
  prepare(audioPath('battle'), pcm);
  audio.activate();
  audio.enter('running');
  audio.playFrame([{ at: 1, cue: 'skill-twin' }]);
  audio.setVisible(false);
});


test('fully muted preferences do not call browser output until a channel is enabled', () => {
  let contexts = 0;
  class Context {
    state = 'running';
    constructor() { contexts++; }
  }
  class Buffer {
    getChannelData() { return new Float32Array(4); }
  }
  const { audio, prepare } = createWebAudio({
    AudioContext: Context as unknown as typeof AudioContext,
    AudioBuffer: Buffer as unknown as typeof AudioBuffer,
    localStorage: { getItem: () => '{"music":{"enabled":false},"effects":{"enabled":false}}' } as unknown as Storage,
  });
  prepare(audioPath('camp'), pcm);
  audio.activate();
  audio.enter('running');
  assert.equal(contexts, 0);
  audio.toggle('effects');
  assert.equal(contexts, 1);
});

test('delayed Web music honors trusted gesture, starts when ready, and keeps the same loop across menu', () => {
  let contexts = 0, starts = 0, stops = 0;
  class Buffer {
    duration = 4;
    getChannelData() { return new Float32Array(4); }
  }
  class Context {
    state = 'suspended'; destination = {}; currentTime = 0;
    constructor() { contexts++; }
    async resume() { this.state = 'running'; }
    createGain() { return { gain: { value: 0 }, connect() {} }; }
    createBufferSource() { return { loop: false, buffer: undefined, onended: null, connect() {}, disconnect() {},
      start() { starts++; }, stop() { stops++; } }; }
  }
  const host = { AudioContext: Context as unknown as typeof AudioContext, AudioBuffer: Buffer as unknown as typeof AudioBuffer };
  const { audio, prepare, withGesture } = createWebAudio(host, { requireTrustedGesture: true });
  withGesture({ isTrusted: false }, () => audio.activate());
  assert.equal(contexts, 0, 'synthetic input must never unlock audio');
  withGesture({ isTrusted: true }, () => audio.activate());
  assert.equal(contexts, 1, 'the trusted gesture unlocks even before bytes arrive');
  assert.equal(starts, 0);
  prepare(audioPath('camp'), pcm);
  assert.equal(starts, 1, 'camp starts when its data arrives');
  audio.enter('menu');
  prepare(audioPath('battle'), pcm);
  prepare(audioPath('camp'), pcm);
  assert.equal(starts, 1, 'loading and login/menu transition must not restart camp');
  audio.setVisible(false);
  assert.equal(stops, 1);
  audio.setVisible(true);
  assert.equal(starts, 2, 'foreground resumes the same loop');
  audio.enter('running');
  assert.equal(starts, 3, 'battle loop starts once');
  audio.enter('paused');
  assert.equal(stops, 3);
  audio.enter('running');
  assert.equal(starts, 4);
  assert.equal(contexts, 1);
});

test('fully muted delayed Web audio waits for a trusted enable gesture', () => {
  let contexts = 0, starts = 0;
  class Buffer { duration = 4; getChannelData() { return new Float32Array(4); } }
  class Context {
    state = 'running'; destination = {}; currentTime = 0;
    constructor() { contexts++; }
    async resume() {}
    createGain() { return { gain: { value: 0 }, connect() {} }; }
    createBufferSource() { return { loop: false, buffer: undefined, onended: null, connect() {}, disconnect() {}, start() { starts++; }, stop() {} }; }
  }
  const { audio, prepare, withGesture } = createWebAudio({
    AudioContext: Context as unknown as typeof AudioContext, AudioBuffer: Buffer as unknown as typeof AudioBuffer,
    localStorage: { getItem: () => '{"music":{"enabled":false},"effects":{"enabled":false}}' } as unknown as Storage,
  }, { requireTrustedGesture: true });
  withGesture({ isTrusted: true }, () => audio.activate());
  prepare(audioPath('camp'), pcm);
  assert.equal(contexts, 0);
  withGesture({ isTrusted: false }, () => audio.toggle('music'));
  assert.equal(contexts, 0, 'synthetic enable cannot create a context');
  withGesture({ isTrusted: true }, () => audio.activate());
  assert.equal(contexts, 1);
  assert.equal(starts, 1);
});
