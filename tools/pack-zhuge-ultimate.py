"""Pack approved Zhuge RGBA sequence and independent authored character cels. Requires Pillow."""
from pathlib import Path
import argparse
import json
from PIL import Image

p = argparse.ArgumentParser()
p.add_argument('--root', type=Path, default=Path('output/three-hero-ultimates'))
p.add_argument('--out', type=Path, default=Path('assets/battle/vfx'))
args = p.parse_args()
source = args.root / 'art/zhuge-liang/user-sequence/frames'
actor = args.root / 'character/zhuge-liang'
files = {}

def fx(n):
    if n not in files:
        files[n] = Image.open(source / f'frame_{n:04}.png').convert('RGBA')
    return files[n]

entries = {}
def add(key, image, origin, scale, source_index):
    # Preserve independently placed pivots; crop only transparent gutters.
    a = image.getchannel('A')
    bounds = a.point(lambda v: 255 if v >= 5 else 0).getbbox()
    if not bounds:
        raise ValueError((key, source_index))
    x, y, right, bottom = bounds
    im = image.crop(bounds).resize((round((right-x)*scale),round((bottom-y)*scale)),Image.Resampling.LANCZOS)
    entries.setdefault(key, []).append((im, [x-origin[0],y-origin[1],right-x,bottom-y],source_index))

def effect(key, indexes, crop, pivot, scale=.23, chase=False):
    for n in indexes:
        im = fx(n)
        anchor=pivot
        if chase:
            # Flight sample deliberately excludes frames in which the glowing tip is clipped by the impact panel.
            peak=max(((x,y) for x in range(100,187) for y in range(267,304)),key=lambda q:sum(im.getpixel(q)))
            anchor=(peak[0],peak[1])
        add(key, im.crop(crop), (anchor[0]-crop[0],anchor[1]-crop[1]),scale,n)

effect('orb',[8,12,15,18,20],(0,0,192,192),(94,95))
effect('pop',[18,20,21,23],(192,0,384,192),(285,94))
effect('lightning',[24,25,27,28,30,31,32,34],(192,0,384,192),(285,94))
effect('flight',[73,75,77,79,80],(0,192,192,384),(0,0),.32,True)
effect('impact',[80,78,80,82,85,89,93,98,104,111],(192,192,384,384),(286,283))
for direction,cells in [('north',range(4)),('south',range(4,6))]:
    body=Image.open(actor/f'{direction}.atlas.png').convert('RGBA')
    for cell in cells:
        add(direction,body.crop((272*cell,0,272*(cell+1),180)),(136,148),.63,cell)

width=512
x=y=2
row=0
placed=[]
manifest={}
for key, frames in entries.items():
    for im, dest, n in frames:
        if x+im.width+2>width:
            x=2; y+=row+4; row=0
        placed.append((im,x,y))
        manifest.setdefault(key,[]).append([x,y,im.width,im.height,*dest,n])
        row=max(row,im.height); x+=im.width+4
atlas=Image.new('RGBA',(width,y+row+2))
for im,x,y in placed:
    atlas.paste(im,(x,y))
name=args.out/'ultimate-zhuge'
atlas.save(name.with_suffix('.webp'),quality=47,alpha_quality=34,method=6)
decoded = Image.open(name.with_suffix('.webp')).convert('RGBA')
assert decoded.size == atlas.size and decoded.getpixel((0,0))[3] == 0
assert all(decoded.crop((x,y,x+w,y+h)).getchannel('A').getextrema()[1] > 0
           for clip in manifest.values() for x,y,w,h,*_ in clip)
name.with_suffix('.json').write_text(json.dumps(manifest,separators=(',',':'))+'\n',encoding='utf-8')
print(atlas.size, name.with_suffix('.webp').stat().st_size)
