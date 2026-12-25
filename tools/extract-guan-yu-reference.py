"""Extract the eight poses from the user's red-faced Guan Yu reference PNG.

The source is the 1200x1600 2-by-4 artwork, not the different PSD design.
This command only writes a staging/reference directory.
"""
import argparse
from hashlib import sha256
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage

SIZE = (1200, 1600)
# Authored screen directions, read from the nose, shoulders and back of the hat.
GRID = (('south', 'south-east'), ('east', 'north-east'),
        ('north', 'north-west'), ('west', 'south-west'))
X = (200, 600, 1000)
Y = (8, 408, 795, 1176, 1580)


def extract(source, out):
    with Image.open(source) as im:
        if im.size != SIZE or im.mode != 'RGBA':
            raise ValueError(f'Expected the supplied {SIZE} RGBA design sheet')
        images = {}
        measurements = {}
        for row, directions in enumerate(GRID):
            for col, direction in enumerate(directions):
                x,y = X[col],Y[row]
                cel = im.crop((x,y,X[col+1],Y[row+1]))
                alpha = cel.getchannel('A')
                core = np.asarray(alpha) > 48
                _, n = ndimage.label(core)
                if n != 1 or core.sum() < 50000 or core[0].any() or core[-1].any() or core[:,0].any() or core[:,-1].any():
                    raise ValueError(f'{direction}: missing, touching or fragmented silhouette')
                # Keep the original RGBA edge around the art; drop only detached
                # low-alpha specks and fully transparent RGB payload.
                mask = Image.fromarray(core).convert('L').filter(ImageFilter.MaxFilter(7))
                clean = Image.new('RGBA', cel.size)
                clean.paste(cel, mask=mask)
                box=clean.getchannel('A').getbbox()
                images[direction]=clean.crop(box)
                measurements[direction]={'sourceBox':[x+box[0], y+box[1],x+box[2],y+box[3]]}
    out.mkdir(parents=True, exist_ok=True)
    for direction, cel in images.items():
        cel.save(out/f'{direction}.png', optimize=True)
    (out/'source.json').write_text(json.dumps({'file':str(source),'sha256':sha256(source.read_bytes()).hexdigest(),'directions':measurements},ensure_ascii=False,indent=2)+'\n',encoding='utf8')


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source',type=Path)
    parser.add_argument('out',type=Path)
    args=parser.parse_args()
    extract(args.source,args.out)
