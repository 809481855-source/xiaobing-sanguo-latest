"""Original two-theme score, rendered offline from the checked-in CC0 instrument kit."""
from dataclasses import dataclass
from functools import lru_cache
import hashlib
import json
from pathlib import Path
import wave

import numpy as np

RATE = 22_050
KIT = Path(__file__).resolve().parent / 'music-samples'
TRACKS = {'camp': ('camp-wind-over-gate.wav', 116, 3, 16),
          'battle': ('battle-flags-on-the-pass.wav', 132, 4, 16)}
PITCH = {'zither-low': 59.0, 'zither-mid': 65.95, 'zither-bright': 75.02, 'zither-high': 83.0,
         'wind-low': 78.06, 'wind-high': 84.04, 'drum-deep': 48, 'drum-tap': 60}


def smooth(t):
    t = np.clip(t, 0, 1)
    return t * t * (3 - 2 * t)


@lru_cache(None)
def read_kit():
    notes = {}
    meta = json.loads((KIT / 'sources.json').read_text(encoding='utf-8'))
    for name in PITCH:
        path = KIT / (name + '.wav')
        if hashlib.sha256(path.read_bytes()).hexdigest() != meta['samples'][name]['trimmedSha256']:
            raise ValueError(f'Unverified instrument source {name}')
        with wave.open(str(path), 'rb') as f:
            if (f.getnchannels(), f.getsampwidth(), f.getframerate()) != (1, 2, RATE):
                raise ValueError(f'Invalid instrument source {name}')
            notes[name] = np.frombuffer(f.readframes(f.getnframes()), '<i2').astype(np.float64) / 32768
    return notes


def zither(midi):
    return min(('zither-low', 'zither-mid', 'zither-bright', 'zither-high'), key=lambda key: abs(PITCH[key] - midi))


@dataclass(frozen=True)
class Note:
    at: float
    midi: float
    beats: float
    gain: float
    instrument: str


def melody(out, at, phrase, gain, instrument=None):
    for beat, pitch, length, velocity in phrase:
        out.append(Note(at+beat, pitch, length, gain*velocity, instrument or zither(pitch)))


# 16-bar waltz: zither motif, a wind reply and a lower bridge before the final reprise.
CAMP_MELODY = [
    [(0,71,.63,1),(.75,75,.60,.86),(1.5,78,.78,1),(2.5,75,.34,.64)],
    [(0,73,.67,.82),(1,71,1.07,.88),(2.25,68,.52,.71)],
    [(0,66,.67,.83),(.75,68,.45,.76),(1.5,71,1.18,.95)],
    [(0,75,1.27,.91),(1.65,73,.48,.76),(2.25,71,.54,.82)],
    [(0,71,.63,.98),(.75,75,.60,.80),(1.5,78,.84,.92),(2.55,80,.28,.61)],
    [(0,83,1.26,.96),(1.65,78,.62,.80),(2.40,75,.43,.68)],
    [(0,73,.67,.86),(.75,75,.41,.64),(1.5,71,.76,.87),(2.4,68,.45,.64)],
    [(0,66,1.72,.9),(2.15,66,.53,.52)],
    [(0,68,.65,.91),(.75,71,.55,.78),(1.5,75,1.1,.93)],
    [(0,78,.89,.83),(1.3,75,.5,.77),(2,73,.8,.86)],
    [(0,71,.77,.80),(1,68,.55,.76),(1.7,66,1.04,.80)],
    [(0,68,1.48,.87),(1.85,71,.58,.74),(2.55,73,.35,.57)],
    [(0,75,.62,.93),(.75,78,.58,.86),(1.5,83,1.02,.98)],
    [(0,80,.76,.80),(1,78,.58,.86),(1.75,75,1.01,.88)],
    [(0,73,.66,.78),(.75,75,.48,.66),(1.5,71,1.12,.94)],
    [(0,71,1.72,.85),(2.35,66,.38,.54)],
]


def camp_score():
    out = []
    chords = [(47,54,59),(49,54,61),(44,51,59),(47,54,63),
              (47,54,63),(44,51,59),(49,56,61),(42,54,61),
              (44,51,59),(44,56,63),(42,54,61),(49,56,59),
              (47,54,63),(44,51,59),(42,54,61),(47,54,59)]
    for bar, phrase in enumerate(CAMP_MELODY):
        start = bar*3
        melody(out,start,phrase,.260 if bar not in (8,9,10,11) else .220)
        root,fifth,top = chords[bar]
        melody(out,start,[(0,root,1.58,.80),(1.04,fifth,.68,.68),(2.04,top,.74,.51)],.248)
        if bar in (1,3,5,7,10,14):
            melody(out,start,[(2.54,fifth+12,.37,.60)],.087)
        if bar in (2,6,9,12):
            melody(out,start,[(.03,60,.32,.50)],.08,'drum-tap')
    for bar, notes in {2:[(.87,75,1.42,.72)],3:[(.18,78,.83,.78),(1.3,75,.51,.65)],
                       6:[(.07,68,1.33,.7)],7:[(.58,73,1.4,.64)],
                       8:[(.15,71,1.48,.72),(1.85,75,.98,.75)],9:[(.14,78,2.28,.85)],
                       10:[(.22,73,1.33,.72),(1.88,71,.74,.68)],11:[(.45,75,1.48,.78)],
                       13:[(.24,83,1.46,.70)],15:[(.5,75,1.33,.60)]}.items():
        for at,pitch,length,velocity in notes:
            melody(out,bar*3,[(at,pitch,length,velocity)],.127,'wind-low' if pitch<=78 else 'wind-high')
    return out


# 16-bar march in the relative minor. The centre lifts the drums to leave room for hits.
BATTLE_MELODY = [
    [(0,68,.60,.98),(.75,71,.39,.73),(1.5,75,.53,.96),(2.25,73,.48,.79),(3,71,.70,.85)],
    [(0,66,.67,.78),(1,68,.43,.74),(1.75,71,1.05,.95),(3.3,68,.43,.66)],
    [(0,68,.53,.89),(.75,71,.41,.72),(1.5,75,.49,.89),(2.25,78,.55,1),(3.2,75,.54,.72)],
    [(0,73,1.18,.94),(1.55,71,.44,.66),(2.25,68,1.18,.86)],
    [(0,71,.58,.89),(.75,75,.45,.80),(1.5,78,.80,1),(2.6,75,.48,.76),(3.4,73,.41,.72)],
    [(0,71,1.03,.87),(1.5,73,.52,.76),(2.25,75,.93,.95),(3.4,78,.43,.68)],
    [(0,80,1.17,1),(1.5,78,.64,.78),(2.35,75,.69,.89),(3.25,73,.57,.70)],
    [(0,71,.89,.85),(1.25,68,1.78,.83)],
    [(0,68,.96,.70),(1.55,71,.66,.70),(3.05,75,.70,.74)],
    [(0,78,1.30,.85),(2.05,75,1.10,.80)],
    [(0,73,.84,.80),(1.24,71,.75,.75),(2.5,68,1.22,.85)],
    [(0,66,.80,.79),(1.25,68,.58,.84),(2.3,71,.58,.76),(3.3,73,.47,.74)],
    [(0,75,.57,.94),(.75,78,.43,.77),(1.5,80,.83,1),(2.6,78,.46,.82),(3.25,75,.58,.78)],
    [(0,73,.76,.86),(1.05,75,.58,.80),(1.9,78,.69,.87),(3,83,.76,.92)],
    [(0,80,.83,.90),(1.14,78,.59,.86),(2.05,75,.55,.79),(3.18,71,.60,.79)],
    [(0,68,1.25,.92),(1.64,71,.56,.73),(2.66,66,.94,.70)],
]


def battle_score():
    out = []
    chords=[(44,51,56),(42,49,54),(44,51,59),(49,56,61),
            (47,54,59),(42,54,61),(44,51,59),(44,56,59),
            (44,51,56),(47,54,59),(49,56,61),(42,49,54),
            (44,51,59),(42,54,61),(49,56,59),(44,51,56)]
    for bar, phrase in enumerate(BATTLE_MELODY):
        start = bar*4
        bridge = 8 <= bar <= 11
        melody(out,start,phrase,.245 if not bridge else .212)
        root,fifth,top=chords[bar]
        arp=[(0,root,1.2,.98),(1.4,fifth,.51,.77),(2,root,.78,.68),(2.78,top,.56,.58),(3.46,fifth,.35,.56)]
        if bridge: arp=[(0,root,1.80,.84),(2,top,1.06,.65),(3.1,fifth,.38,.44)]
        melody(out,start,arp,.252)
        if not bridge or bar==11:
            hits = [(0,48,.68,.92)] if bar%2 else [(0,48,.70,.96),(2.65,48,.48,.65)]
            melody(out,start,hits,.166,'drum-deep')
            melody(out,start,[(1.55,60,.37,.64),(3.53,60,.36,.61)] if bar%4!=3 else
                   [(2.83,60,.34,.54),(3.25,60,.34,.59),(3.65,60,.34,.70)],.108,'drum-tap')
        if bar in (2,5,6,8,9,12,13):
            pitch={2:68,5:73,6:75,8:71,9:75,12:83,13:80}[bar]
            melody(out,start,[(.25,pitch,1.43,.7),(2.15,pitch-2,1.0,.58)],.113,
                   'wind-low' if pitch <= 78 else 'wind-high')
    return out


def render(key):
    _, bpm, beats, bars = TRACKS[key]
    unit = 60 / bpm
    samples = round(bars * beats * unit * RATE)
    out=np.zeros(samples)
    rng=np.random.default_rng(601 if key=='camp' else 613)
    score=(camp_score if key=='camp' else battle_score)()
    for note in score:
        source=read_kit()[note.instrument]
        ratio=2**((note.midi-PITCH[note.instrument])/12)
        time=note.beats*unit
        count=min(round(time*RATE),int((len(source)-1)/ratio))
        at=round((note.at*unit if note.at==0 else note.at*unit+rng.uniform(-.0055,.0055))*RATE) % samples
        frame=np.arange(count)
        signal=np.interp(frame*ratio,np.arange(len(source)),source)
        attack=round(RATE*(.019 if note.instrument.startswith('wind') else .003))
        release=round(RATE*(.104 if note.instrument.startswith('wind') else min(.090,time*.24)))
        signal*=smooth(frame/max(1,attack))*smooth((count-1-frame)/max(1,release))
        signal*=note.gain*rng.uniform(.945,1.055)
        end=min(at+count,samples)
        out[at:end]+=signal[:end-at]
        out[:count-(end-at)]+=signal[end-at:]
    # Subtle early reflections offline, no additional runtime nodes, circular across loop edge.
    out=out + .102*np.roll(out,round(RATE*.074)) + .044*np.roll(out,round(RATE*.131))
    # Moderate soft compression: keep the score present without pushing footwork/cannon off a phone speaker.
    out=np.tanh(out*1.85)
    out-=np.mean(out)
    # Start at a smooth zero crossing close to the first beat (no added gap).
    step=np.diff(out[:round(RATE*.014)])
    bias=abs(out[1:len(step)+1])+abs(out[:len(step)])+3*abs(step)+np.arange(len(step))*1.2e-6
    out=np.roll(out,-int(np.argmin(bias)+1))
    return .59*out/np.max(np.abs(out))
