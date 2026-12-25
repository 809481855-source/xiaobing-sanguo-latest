"""Crop, align and pack VFX Studio RGBA exports. Does not draw or synthesize any effect pixels."""
import argparse
import json
import math
import re
from pathlib import Path
from PIL import Image, ImageOps

BASE = {
    'twin': ('hero-vfx-light/twin', [0,1,2,3,4,5,6,7], list(range(8,16)), 110),
    'iron': ('hero-vfx-flats/iron', [2,3,4,5,6,7], list(range(8,16)), 116),
    'jade': ('hero-vfx-flats/jade', [1,2,3,4,5,6,7], list(range(8,16)), 136),
    'thunder': ('hero-vfx-flats/thunder', [2,3,4,5,6], list(range(9,16)), 104),
    'halberd': ('hero-vfx-flats/halberd', [0,1,2,3,4,5,6], list(range(8,16)), 132),
    'wind': ('hero-vfx-orbit/orbs', list(range(8)), list(range(16)), 135),
    'shadow': ('hero-vfx-remaining/shadow', list(range(8)), list(range(8,16)), 122),
    'petal': ('hero-vfx-flats/petal', list(range(4,8)), list(range(8,16)), 154),
    'flame': ('hero-vfx-remaining/flame', list(range(8)), list(range(8,16)), 138),
    'satellite': ('hero-vfx-orbit/orbs', list(range(8,16)), list(range(8)), 56),
    'wake': ('hero-vfx-flats/wake', list(range(8)), list(range(8,16)), 0),
    'petal-charge': ('hero-vfx-flats/petal', list(range(4)), [3], 0),
}
COLORS = {'twin':'#b8eee2','iron':'#4d91fa','jade':'#38d8b2','thunder':'#b969fc','halberd':'#f56566',
          'wind':'#34aef8','shadow':'#9e67ef','petal':'#fa78b1','flame':'#f88a46'}
F = Image.Resampling.LANCZOS


def read(root, folder):
    path = root / folder
    meta = json.loads((path/'image-result.json').read_text(encoding='utf-8'))
    if not meta['transparent'] or not re.fullmatch('[0-9a-f]{32}', meta['imageJob']):
        raise ValueError(f'{path}: not a transparent Studio export')
    with Image.open(path/'sheet.png') as image:
        if (image.format != 'PNG' or image.mode != 'RGBA' or image.size != (meta['width'],meta['height'])
                or image.width % 4 or image.height % 4 or image.getchannel('A').getextrema() != (0,255)):
            raise ValueError(f'{path}: invalid RGBA PNG')
        w,h=image.width//4,image.height//4
        frames=[]
        for i in range(16):
            x,y=i%4*w,i//4*h
            pixels=image.crop((x,y,x+w,y+h))
            if pixels.getchannel('A').getextrema()[1] < 50:
                raise ValueError(f'{path}: unexpectedly blank cell {i}')
            frames.append(pixels)
    return meta,frames


def bounds(image, threshold=12):
    return image.getchannel('A').point(lambda v: 255 if v>=threshold else 0).getbbox()


def canvas(image, style, phase):
    w,h=image.size
    if style == 'thunder' and phase == 'flight':
        x0,y0,x1,y1 = bounds(image,30)
        # Normalize endpoints for width-to-distance stretching in the renderer.
        return image.crop((x0-3,y0-5,x1+3,y1+5)).resize((192,192),F)
    if style == 'wake':
        x0,y0,x1,y1 = bounds(image,20)
        return image.crop((x0-4,y0-6,x0+round((x1-x0)*.75),y1+6)).resize((192,192),F)
    side=max(w,h)
    square=Image.new('RGBA',(side,side)); square.paste(image,((side-w)//2,(side-h)//2))
    if style == 'petal' and phase == 'hit':
        # Original petal fan is reused in three orientations to form the approved radial bloom.
        square=Image.new('RGBA',(side,side))
        source=Image.new('RGBA',(side,side));source.paste(image,((side-w)//2,(side-h)//2))
        for turn in (0,118,238):
            layer=source.rotate(turn,Image.Resampling.BICUBIC)
            square.alpha_composite(layer)
    return square


def write_atlas(frames, path, cell, columns=4):
    atlas=Image.new('RGBA',(cell*columns,cell*math.ceil(len(frames)/columns)))
    for i,frame in enumerate(frames):
        atlas.paste(frame.resize((cell-6,cell-6),F),(i%columns*cell+3,i//columns*cell+3))
    atlas.save(path,optimize=True)


def build(root, out):
    out.mkdir(parents=True,exist_ok=True)
    styles={}
    for style,(folder, flight, hit, hit_width) in BASE.items():
        meta,source=read(root,folder); hit_meta=meta
        if style in ('wind','satellite'):hit_meta,hit_source=read(root,'hero-vfx-orbit/burst')
        else:hit_source=source
        cells=[canvas(source[i],style,'flight') for i in flight]+[canvas(hit_source[i],style,'hit') for i in hit]
        cell= 176 if style in ('jade','wind','petal') else 104 if style in ('satellite','wake','petal-charge') else 144
        file=f'hero-skill-{style}.png'
        write_atlas(cells,out/file,cell)
        styles[style]=dict(file=file,width=cell,height=cell,columns=4,flightFrames=len(flight),hitFrames=len(hit),
            hitWidth=hit_width,imageJob=meta['imageJob'],hitJob=hit_meta['imageJob'],model=meta['model'])
    meta,source=read(root,'hero-vfx-toon/motes')
    flecks=[]
    for color in COLORS.values():
        for i in (0,2,4,6,8,10,12,14):
            original=source[i]
            shade=ImageOps.colorize(original.convert('L'),'#243343',color,'#e5f3ff')
            shade.putalpha(original.getchannel('A')); flecks.append(shade)
    file='hero-skill-particles.png'; write_atlas(flecks,out/file,56,columns=8)
    payload=dict(styles=styles,particles=dict(file=file,rows=list(COLORS),cell=56,frames=8,imageJob=meta['imageJob']))
    (out/'hero-skill-sequences.json').write_text(json.dumps(payload,indent=2)+'\n',encoding='utf-8')


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source',type=Path,help='Root containing the reviewed Studio job directories')
    parser.add_argument('--output',type=Path,default=Path('assets/battle/vfx'))
    options=parser.parse_args();build(options.source,options.output)
