export const AUDIO_SAMPLE_RATE = 22050;

/** The local bank exports canonical 44-byte, mono PCM16 WAV headers. */
export function readGameWav(bytes: ArrayBuffer, samples: number): DataView {
  const pcm = new DataView(bytes);
  if (bytes.byteLength !== 44 + 2 * samples || !Number.isSafeInteger(samples) || samples < 1 ||
    pcm.getUint32(0) !== 0x52494646 || pcm.getUint32(4, true) !== bytes.byteLength - 8 ||
    pcm.getUint32(8) !== 0x57415645 || pcm.getUint32(12) !== 0x666d7420 || pcm.getUint32(16, true) !== 16 ||
    pcm.getUint16(20, true) !== 1 || pcm.getUint16(22, true) !== 1 || pcm.getUint32(24, true) !== AUDIO_SAMPLE_RATE ||
    pcm.getUint32(28, true) !== AUDIO_SAMPLE_RATE * 2 || pcm.getUint16(32, true) !== 2 || pcm.getUint16(34, true) !== 16 ||
    pcm.getUint32(36) !== 0x64617461 || pcm.getUint32(40, true) !== samples * 2) throw new Error('Invalid game WAV');
  return new DataView(bytes, 44);
}

export function copyWavSamples(pcm: DataView, output: Float32Array) {
  for (let i = 0; i < output.length; i++) output[i] = pcm.getInt16(i * 2, true) / 32768;
}
