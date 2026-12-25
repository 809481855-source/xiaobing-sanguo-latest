"""Build conservative first-contact hit masks from the exact Studio-rendered burst frames."""
from pathlib import Path
import hashlib, json, math, sys
from PIL import Image
root = Path(__file__).resolve().parents[1]
base = root / 'assets/battle/vfx'
manifest = json.loads((base / 'hero-skill-sequences.json').read_text(encoding='utf-8-sig'))
enhanced = json.loads((base / 'hero-skill-enhanced.json').read_text(encoding='utf-8-sig'))
result = {'grid': 64, 'alphaThreshold': 16, 'styles': {}}
for style in ('halberd', 'wind', 'petal', 'shadow', 'flame'):
    if style in ('shadow','flame'):
        path = base / enhanced['file']
        phase = enhanced['styles'][style]['phases']['hit']
        index = 1 if style == 'flame' else 0
        w=h=enhanced['cell']
        box=(index*w,phase['row']*h,(index+1)*w,(phase['row']+1)*h)
        widthFactor,heightFactor = (2/phase['visible'][0],2/phase['visible'][1])
        sourceFrame=f"row:{phase['row']},column:{index}"
    else:
        clip=manifest['styles'][style];path=base/clip['file'];w,h=clip['width'],clip['height']
        index=clip['flightFrames'];col=clip['columns']
        box=(index%col*w,index//col*h,(index%col+1)*w,(index//col+1)*h)
        widthFactor=heightFactor=2/.76
        sourceFrame=f"row:{index//col},column:{index%col}"
    first=Image.open(path).convert('RGBA').crop(box).getchannel('A')
    bits=bytearray(512)
    for y in range(64):
        for x in range(64):
            cell=(math.floor(x*w/64),math.floor(y*h/64),math.ceil((x+1)*w/64),math.ceil((y+1)*h/64))
            if first.crop(cell).getextrema()[0]>=result['alphaThreshold']:
                n=y*64+x;bits[n//8] |= 1 << (n%8)
    result['styles'][style]={'file':path.name,'sha256':hashlib.sha256(path.read_bytes()).hexdigest(),
        'sourceFrame':sourceFrame,'widthFactor':widthFactor,'heightFactor':heightFactor,'bits':bits.hex()}
output=base/'hero-burst-hit-masks.json'
text=json.dumps(result,indent=2)+'\n'
if '--check' in sys.argv:
    if not output.exists() or output.read_text(encoding='utf-8-sig')!=text:raise SystemExit('Hero burst hit masks are stale')
    print('Hero burst hit masks match their source art')
else:
    output.write_text(text,encoding='utf-8');print('Wrote',output)
