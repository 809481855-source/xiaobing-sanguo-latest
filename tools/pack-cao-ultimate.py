"""Pack approved Cao Cao VFX Studio image(s) plus authored extracted PNG frames.

Only resample, tone grade and isolate already painted light. No particle or shape drawing.
The packed alpha WebP is used directly on every platform; Python 3, Pillow and NumPy are needed to repack.
"""
from pathlib import Path
from PIL import Image
import numpy as np
import hashlib, json

ROOT = Path(__file__).resolve().parents[1]
REVIEW = ROOT / 'output/three-hero-ultimates/art/cao-cao'
DEST = ROOT / 'assets/battle/vfx'
SIZE = (212, 150)
ELECTRIC_FRAMES = (0, 2, 4, 6)
alpha_clip = (52, 12, 315, 200)
source_clip = tuple(round(v * (1344/384 if i % 2 == 0 else 756/213)) for i, v in enumerate(alpha_clip))

def grade(src):
    a = np.array(src.convert('RGBA')); rgb = a[:, :, :3].astype(np.float32) / 255
    y = rgb @ np.array([.2126, .7152, .0722])
    pin = lambda v: np.clip(v, 0, 1)
    ease = lambda v: pin(v)**2 * (3 - 2 * pin(v))
    shade, bright = 1-ease((y-.12)/.43), ease((y-.66)/.27)
    toned=rgb*(1-.47*shade[:,:,None]); toned[:,:,0]+=shade*.046*pin((rgb[:,:,2]-.08)/.47)
    toned += (1-toned)*(.57*bright[:,:,None]); a[:,:,:3]=(pin(toned)*255+.5).astype(np.uint8)
    return Image.fromarray(a)

atlas = Image.new('RGBA', (648, 462))
metadata = {'atlas': 'ultimate-cao.webp', 'cell': list(SIZE), 'artAnchor': [(299-52)/(315-52), (107-12)/(200-12)], 'clips': {},
    'studio': {'waveImage': 'f9608d24b54f48908509189ea1fb7f12', 'video': 'be3ac4e82b484ac18ce5e7440e31f30b',
    'sequence': 'eb172ef5e83d433093dc4403de7eab69', 'muzzleImage': '1535a3e1388148b6928de18ca78b3a42'}}
files={}
def read(p):
    files[p.relative_to(REVIEW).as_posix()]=hashlib.sha256(p.read_bytes()).hexdigest()
    im=Image.open(p).convert('RGBA'); assert im.getchannel('A').getextrema()[0]==0
    return im

def add(name, index, im, size=SIZE):
    x=(index%3)*216+2; y=(index//3)*154+2
    cell=im.resize(size,Image.Resampling.LANCZOS)
    atlas.paste(cell,(x,y));metadata['clips'].setdefault(name,[]).append([x,y,*size])

base = read(REVIEW/'wave-revised.png')
assert base.size == (1344,756)
graded = grade(base)
assert graded.getchannel('A').tobytes()==base.getchannel('A').tobytes()
add('blade',0,graded.crop(source_clip))

for i, frame in enumerate(ELECTRIC_FRAMES,1):
    png = read(REVIEW/'sequence/frames'/f'frame_{frame:04}.png')
    dst=np.array(png.crop(alpha_clip)); assert png.size==(384,213)
    luma=dst[:,:,:3]@np.array([.2126,.7152,.0722])
    # Retain the white/purple strokes from the actual Studio video. Never use this cutout alone as the blade.
    matte=np.clip((luma-163)/93,0,1)
    dst[:,:,3]=(dst[:,:,3]*matte).astype(np.uint8)
    add('electric',i,Image.fromarray(dst),(191,135))

muzzle=read(REVIEW/'muzzle-candidate.png')
assert muzzle.size==(1024,1024)
add('muzzle',5,muzzle.crop((24,81,996,1001)),(112,108))
# The tall inner stroke of the approved raw near-end painting, separated from the wide release flares.
charge=np.array(muzzle.crop((306,145,711,885)))
x,y=np.meshgrid(np.linspace(0,1,charge.shape[1]),np.linspace(0,1,charge.shape[0]))
edges=np.minimum(np.clip(np.minimum(x,1-x)/.20,0,1),np.clip(np.minimum(y,1-y)/.15,0,1))
charge[:,:,3]=(charge[:,:,3]*edges).astype(np.uint8)
add('charge',6,Image.fromarray(charge),(101,146))
add('impact',7,muzzle.crop((270,350,738,775)),(78,72))
metadata['sourceSha256']=files
atlas.save(DEST/'ultimate-cao.webp','WEBP',quality=84,method=6,exact=True,alpha_quality=100)
assert Image.open(DEST/'ultimate-cao.webp').convert('RGBA').getchannel('A').tobytes()==atlas.getchannel('A').tobytes()
(DEST/'ultimate-cao.json').write_text(json.dumps(metadata,indent=2)+'\n',encoding='utf-8')
print('Packed', atlas.size, (DEST/'ultimate-cao.webp').stat().st_size, 'bytes from Studio assets')