"""Render the original sampled score and deterministic cues into the offline PCM bank."""
import argparse
import io
import json
from pathlib import Path
import wave

import numpy as np

from music_score import TRACKS, render as render_score

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'assets/audio'
RATE = 22_050
TAU = 2 * np.pi


def frames(seconds):
    return round(RATE * seconds)


def clock(seconds):
    return np.arange(frames(seconds), dtype=np.float64) / RATE


def ramp(t, start, end):
    x = np.clip((t - start) / max(1 / RATE, end - start), 0, 1)
    return x * x * (3 - 2 * x)


def window(t, attack, release):
    return ramp(t, 0, attack) * (1 - ramp(t, (len(t) - 1) / RATE - release, t[-1]))


def noise(t, seed, low, high):
    """A deterministic soft band of air, not full-spectrum crackle."""
    raw = np.random.default_rng(seed).standard_normal(len(t))
    def smooth(cutoff):
        n = max(3, int(RATE / cutoff) | 1)
        kernel = np.hanning(n)
        return np.convolve(raw, kernel / kernel.sum(), mode='same')
    return (smooth(high) - smooth(low)) * 2.2


def hz(midi):
    return 440 * 2 ** ((midi - 69) / 12)


def pluck(midi, dur, seed, bright=.35):
    t = clock(dur)
    f = hz(midi)
    p = TAU * f * t + .18 * (1 - np.exp(-t * 90))
    tuned = np.sin(p) + .24 * np.sin(2 * p + .5) * np.exp(-9 * t)
    tuned += bright * (.44 * np.sin(p * 3.006) * np.exp(-18 * t) + .28 * np.sin(p * 5.05) * np.exp(-32 * t))
    return window(t, .006, min(.11, dur * .38)) * (np.exp(-t * (5 + bright * 4)) * tuned + noise(t, seed, 700, 4100) * .08 * np.exp(-t * 80))


def drum(dur, f, seed):
    t = clock(dur)
    p = TAU * (f * t + 40 * .014 * (1 - np.exp(-t / .014)))
    return window(t, .004, .07) * (np.sin(p) * np.exp(-t * 26) + .24 * np.sin(1.66 * p) * np.exp(-t * 42) +
        .27 * noise(t, seed, 380, 2500) * np.exp(-t * 83))


def mix(dst, at, wave, gain):
    a = frames(at)
    n = max(0, min(len(dst) - a, len(wave)))
    dst[a:a+n] += wave[:n] * gain


def sweep(out, at, dur, f0, f1, gain, partial=0, ring=0, seed=0):
    t = clock(dur)
    p = TAU * (f0*t + .5*(f1-f0)*t*t/dur)
    shape = window(t, min(.02, dur*.18), dur*.53)
    if ring:
        shape *= .65 + .35 * np.sin(TAU*ring*t)**2
    signal = np.sin(p) + partial * np.sin(2.33*p) + (.16 * noise(t, seed, 520, 3300) if seed else 0)
    mix(out, at, signal * shape, gain)


def release(style):
    # One rendered buffer per release, not multiple live audio objects.
    lengths = {'twin': .21, 'iron': .19, 'jade': .18, 'thunder': .20, 'halberd': .23,
               'wind': .24, 'shadow': .22, 'petal': .22, 'flame': .20}
    out = np.zeros(frames(lengths[style]))
    if style == 'twin':      # gold: two small warm slices, not two cues
        sweep(out, 0, .107, 330, 645, .6, .18, seed=11)
        sweep(out, .060, .143, 510, 770, .48, .22, seed=12)
    elif style == 'iron':    # cobalt: a quick dark blade with a frosted tip
        sweep(out, 0, .185, 510, 182, .70, .35, seed=21)
        mix(out, .028, pluck(82, .13, 22, .85), .23)
    elif style == 'jade':    # jade: a bright, clean advancing crescent
        sweep(out, 0, .17, 340, 815, .62, .19, seed=31)
        mix(out, .050, pluck(79, .115, 32, .52), .28)
    elif style == 'thunder': # short triple electrical texture, no sustained replay
        for i, at in enumerate((0, .048, .091)):
            sweep(out, at, .08, 760-75*i, 305-30*i, .63-i*.11, .37, 43, 40+i)
    elif style == 'halberd': # spinning low sweep, a quick upper turn
        sweep(out, 0, .225, 180, 425, .74, .28, 18, 51)
        sweep(out, .077, .136, 720, 360, .26, .15)
    elif style == 'wind':    # stable orb with a descending orbit over the rising core
        sweep(out, 0, .234, 310, 615, .65, .13, 12, 61)
        sweep(out, .038, .188, 745, 511, .27, .12)
    elif style == 'shadow':
        sweep(out, 0, .213, 375, 164, .67, .21, 8, 71)
        sweep(out, .029, .178, 240, 317, .32, .30, 10)
    elif style == 'petal':
        for i, n in enumerate((74, 79, 86)):
            mix(out, .033*i, pluck(n, .15, 80+i, .33), .53-i*.08)
    elif style == 'flame':
        t = clock(.194)
        mix(out, 0, noise(t, 90, 300, 3600)*window(t, .022, .112), .66)
        sweep(out, .014, .174, 226, 411, .47, .14, 17, 91)
    return out


def hero_contact():
    # Fits between three 60 Hz onsets; a transient and fast-decaying tail, not a long ringing note.
    t = clock(.042)
    phase = TAU * (225 * t + 72 * .004 * (1 - np.exp(-t / .004)))
    return window(t, .0015, .011) * (np.sin(phase) * np.exp(-112*t) +
        .58*noise(t, 202, 570, 4300)*np.exp(-155*t))


def cannon_fire():
    t = clock(.107)
    phase = TAU * (122*t + 92*.014*(1-np.exp(-t/.014)))
    bang = .8*np.sin(phase)*np.exp(-40*t) + noise(t, 280, 430, 4600)*.51*np.exp(-113*t)
    mix(bang, .016, drum(.085, 182, 287), .19)
    return bang * window(t, .0024, .029)


def cannon_blast():
    t = clock(.167)
    phase = TAU * (87*t + 97*.028*(1-np.exp(-t/.028)))
    blast = .92*np.sin(phase)*np.exp(-27*t) + noise(t, 310, 190, 3300)*.89*np.exp(-38*t)
    mix(blast, .023, noise(clock(.117), 313, 450, 4600)*window(clock(.117), .013, .087), .32)
    return blast * window(t, .004, .045)


def ui_feedback(kind):
    # Light wood and plucked tones, with fast tails and no reverberation at runtime.
    duration = {'click': .052, 'open': .095, 'close': .088, 'refresh': .125, 'upgrade': .160}[kind]
    t = clock(duration)
    out = np.zeros(len(t))
    if kind == 'click':
        mix(out, 0, drum(.048, 460, 401), .62)
        mix(out, .002, noise(clock(.026), 402, 920, 3400)*window(clock(.026), .002, .018), .25)
    elif kind in ('open', 'close'):
        notes = (72, 79) if kind == 'open' else (77, 70)
        for i, note in enumerate(notes):
            mix(out, .028*i, pluck(note, .067 - .007*i, 410+i, .21), .58 - .12*i)
    elif kind == 'refresh':
        for i, note in enumerate((71, 76, 81)):
            mix(out, .028*i, pluck(note, .065, 420+i, .23), .42 + .08*i)
    else:
        for i, note in enumerate((72, 76, 84)):
            mix(out, .029*i, pluck(note, .098, 430+i, .30), .48 + .08*i)
    return out * window(t, .0015, .012)


def effects():
    rows = {f'skill-{style}': (f'new-release-{style}', release(style), .68) for style in
            ('twin', 'iron', 'jade', 'thunder', 'halberd', 'wind', 'shadow', 'petal', 'flame')}
    rows.update({f'ui-{kind}': (f'ui-{kind}', ui_feedback(kind), .40) for kind in
                 ('click', 'open', 'close', 'refresh', 'upgrade')})
    return {**rows, 'hero-hit': ('combat-hero-contact', hero_contact(), .62),
        'cannon-fire': ('combat-cannon-fire', cannon_fire(), .58),
        'cannon-blast': ('combat-cannon-blast', cannon_blast(), .61)}


def read_music(check=False):
    for key, (file, bpm, beats, bars) in TRACKS.items():
        excerpt = render_score(key)
        count = frames(bars * beats * 60 / bpm)
        if len(excerpt) != count or abs(excerpt[-1] - excerpt[0]) > .004:
            raise ValueError(f'Invalid duration or loop edge: {file}')
        output = OUT / file
        payload = wav_bytes(excerpt)
        if check:
            if output.read_bytes() != payload:
                raise ValueError(f'Stale rendered score: {output}')
        else:
            output.write_bytes(payload)
        yield key, file, excerpt


def normalized(sample, peak):
    return peak * sample / np.max(np.abs(sample))


def wav_bytes(signal):
    pcm = np.rint(np.clip(signal, -1, 1) * 32767).astype('<i2')
    stream = io.BytesIO()
    with wave.open(stream, 'wb') as output:
        output.setparams((1, 2, RATE, 0, 'NONE', 'not compressed'))
        output.writeframes(pcm.tobytes())
    return stream.getvalue()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true')
    parser.add_argument('--preview', type=Path, help='Write an optional listening reel (outside runtime assets)')
    parser.add_argument('--music-preview', type=Path, help='Export both full music loops with a short pause between them')
    args = parser.parse_args()
    rows = effects()
    manifest = {}
    music = list(read_music(args.check))
    for key, file, sample in music:
        manifest[key] = {'file': file, 'durationMs': round(1000 * len(sample) / RATE), 'samples': len(sample)}
    for key, (name, sample, peak) in rows.items():
        if not np.all(np.isfinite(sample)) or not np.any(sample):
            raise ValueError(f'Empty or invalid wave: {key}')
        if len(sample) > frames(.260) or abs(sample[0])+abs(sample[-1]) > 1e-7:
            raise ValueError(f'Cue outside time/edge budget: {key}')
        wavefile = OUT / (name + '.wav')
        payload = wav_bytes(normalized(sample, peak))
        manifest[key] = {'file': wavefile.name, 'durationMs': round(1000 * len(sample) / RATE), 'samples': len(sample)}
        if args.check:
            if wavefile.read_bytes() != payload:
                raise ValueError(f'Stale sound: {wavefile}')
        else:
            wavefile.write_bytes(payload)
    text = json.dumps(manifest, indent=2) + '\n'
    bank = OUT / 'manifest.json'
    if args.check:
        if bank.read_text(encoding='utf-8') != text:
            raise ValueError('Stale audio manifest')
        on_disk = {p.name for p in OUT.iterdir() if p.suffix.lower() in {'.wav','.mp3','.ogg','.m4a','.aac','.flac','.opus'}}
        if on_disk != {row['file'] for row in manifest.values()}:
            raise ValueError(f'Unexpected audio assets: {on_disk - {row["file"] for row in manifest.values()}}')
    else:
        bank.write_text(text, encoding='utf-8')
    if args.preview:
        clips = []
        for _, _, sample in music:
            portion = sample[:frames(9)].copy()
            portion *= window(np.arange(len(portion))/RATE, .07, .3)
            clips += [portion, np.zeros(frames(.44))]
        for _, sample, peak in rows.values():
            clips += [normalized(sample, peak), np.zeros(frames(.32))]
        args.preview.parent.mkdir(parents=True, exist_ok=True)
        args.preview.write_bytes(wav_bytes(np.concatenate(clips)))
    if args.music_preview:
        args.music_preview.parent.mkdir(parents=True, exist_ok=True)
        args.music_preview.write_bytes(wav_bytes(np.concatenate([music[0][2], np.zeros(frames(1.1)), music[1][2]])))
    samples = sum(row['samples'] for row in manifest.values())
    print(f'{len(manifest)} clips, {RATE} Hz mono, {samples * 4 / 2**20:.2f} MiB float PCM')



if __name__ == '__main__':
    main()
