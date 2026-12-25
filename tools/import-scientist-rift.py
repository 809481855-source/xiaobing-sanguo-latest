"""Pack the approved Studio art and fixed-mask 60 Hz light loop for story-only loading."""
from pathlib import Path
from importlib.util import spec_from_file_location, module_from_spec
from hashlib import sha256
import json
from PIL import Image

ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'assets/story'
SOURCE=ROOT/'output/scientist-space-rift'
ENV=spec_from_file_location('rift_preview',SOURCE/'preview.py')
PREVIEW=module_from_spec(ENV)
ENV.loader.exec_module(PREVIEW)


def pack():
    PREVIEW.rift=PREVIEW.studio('burst', range(8))
    PREVIEW.prepare_light_layers()
    blast=PREVIEW.studio('detonate',range(7))
    # Common trimmed registration on the fixed original full cel. Guard gutters keep
    # texture sampling out of adjacent frames. Fixed-size cells preserve every Alpha pixel.
    crop=(12,48,500,208)
    w,h=168,52
    loop=Image.new('RGBA',(w*10,h*6))
    alphas=set(); rgb=set()
    for i in range(60):
        cel=PREVIEW.live_light(i/60,loop=True).crop(crop).resize((w,h),Image.Resampling.LANCZOS)
        a=cel.getchannel('A'); bounds=a.getbbox(); assert bounds and min(bounds[0],bounds[1],w-bounds[2],h-bounds[3])>=2
        assert a.crop((70,24,107,25)).getextrema()==(255,255)
        alphas.add(sha256(a.tobytes()).hexdigest()); rgb.add(sha256(cel.tobytes()).hexdigest())
        loop.paste(cel,((i%10)*w,(i//10)*h))
    assert len(alphas)==1 and len(rgb)==60
    sprites=Image.new('RGBA',(224*4,112*4))
    cels=[PREVIEW.rift[i] for i in range(8)]+[blast[i] for i in range(7)]
    for i,im in enumerate(cels):
        cel=im.resize((224,112),Image.Resampling.LANCZOS)
        r=cel.getchannel('A').getbbox(); assert r and min(r[0],r[1],224-r[2],112-r[3])>=1, (i,r)
        sprites.paste(cel,((i%4)*224,(i//4)*112))
    for image,name in [(loop,'scientist-rift-loop.webp'),(sprites,'scientist-rift-cast.webp')]:
        p=OUT/name
        image.save(p,lossless=True,quality=93,method=6)
        with Image.open(p) as decoded:
            # Colors of fully transparent pixels are deliberately not needed. Assert all visible RGBA pixels.
            rounded=image.copy(); rounded.paste((0,0,0,0),(0,0,image.width,image.height),image.getchannel('A').point(lambda v:255 if v==0 else 0))
            decoded=decoded.convert('RGBA')
            decoded.paste((0,0,0,0),(0,0,decoded.width,decoded.height),decoded.getchannel('A').point(lambda v:255 if v==0 else 0))
            assert decoded.tobytes()==rounded.tobytes()
    meta={'approvedImageJob':json.loads((SOURCE/'burst-result.json').read_text(encoding='utf-8-sig'))['imageJob'],
          'explosionImageJob':json.loads((SOURCE/'detonate-result.json').read_text(encoding='utf-8-sig'))['imageJob'],
          'loop':{'width':w,'height':h,'columns':10,'frames':60,'fps':60,'sourceSize':[512,256],'crop':crop,
                  'alphaSha256':next(iter(alphas))},
          'cast':{'width':224,'height':112,'columns':4,'frames':len(cels)}}
    (OUT/'scientist-rift.json').write_text(json.dumps(meta,indent=2)+'\n',encoding='utf-8')
    print(meta,[(p.name,p.stat().st_size) for p in OUT.glob('scientist-rift-*.webp')])

if __name__=='__main__':
    pack()





