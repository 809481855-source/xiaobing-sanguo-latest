"""Trim/pin locally downloaded VCSL WAVs for offline scoring. Does not use a network."""
import argparse
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import wave

from imageio_ffmpeg import get_ffmpeg_exe
import numpy as np

from music_score import KIT, PITCH, RATE, smooth


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source',type=Path,help='Folder containing originals.json, LICENSE.txt and original CC0 WAVs')
    folder=parser.parse_args().source
    meta=json.loads((folder/'originals.json').read_text(encoding='utf-8'))
    if set(meta['samples']) != set(PITCH):
        raise ValueError('Unexpected instrument bank')
    KIT.mkdir(parents=True,exist_ok=True)
    shutil.copyfile(folder/'LICENSE.txt',KIT/'LICENSE.txt')
    for name, item in meta['samples'].items():
        src=folder/(name+'.wav')
        if hashlib.sha256(src.read_bytes()).hexdigest()!=item['sha256']:
            raise ValueError(f'Unexpected recording bytes: {src}')
        hz=94 if name.startswith('drum') else 52
        raw=subprocess.run([get_ffmpeg_exe(),'-loglevel','error','-i',str(src),'-vn',
            '-af',f'highpass=f={hz}','-ac','1','-ar',str(RATE),'-f','s16le','-bitexact','pipe:1'],
            stdout=subprocess.PIPE,check=True).stdout
        x=np.frombuffer(raw,'<i2').astype(np.float64)/32768
        peak=np.max(abs(x[:round(RATE*1.4)]))
        onset=int(np.argmax(abs(x)>peak*.048))
        lead=round(RATE*.008) if name.startswith('wind') else round(RATE*.001)
        i=max(0,onset-lead)
        length=round(RATE*item['length'])
        x=x[i:i+length].copy()
        y=np.arange(len(x))
        x-=np.mean(x)
        x*=smooth(y/(RATE*.002))*smooth((len(x)-1-y)/(RATE*.062))
        x*=.85/np.max(abs(x))
        dest=KIT/(name+'.wav')
        with wave.open(str(dest),'wb') as f:
            f.setparams((1,2,RATE,0,'NONE','not compressed'))
            f.writeframes(np.rint(x*32767).astype('<i2').tobytes())
        item['trimmedSha256']=hashlib.sha256(dest.read_bytes()).hexdigest()
        item.pop('midi',None)
    (KIT/'sources.json').write_text(json.dumps(meta,indent=2)+'\n',encoding='utf-8')


if __name__=='__main__':
    main()
