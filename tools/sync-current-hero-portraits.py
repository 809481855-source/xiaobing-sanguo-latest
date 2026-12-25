from pathlib import Path
from PIL import Image
import hashlib,json
root=Path(__file__).resolve().parent.parent
battle=root/'assets/battle'
sprites_path=battle/'sprites.json'
metrics_path=battle/'hero-metrics.json'
manifest=json.loads((battle/'hero-attacks/manifest.json').read_text('utf-8'))
sprites=json.loads(sprites_path.read_text('utf-8'))
metrics=json.loads(metrics_path.read_text('utf-8'))
a=metrics['atlas']; w,h=a['w'],a['h']
out=battle/'hero-portraits-current'; out.mkdir(exist_ok=True)
for hero,desc in manifest['heroes'].items():
    src=battle/'hero-attacks'/desc['file']
    with Image.open(src) as im:
        im=im.convert('RGBA')
        if im.width < w or im.height < 5*h: raise ValueError(f'Invalid atlas: {src}')
        frame=im.crop((0,4*h,w,5*h)); bounds=frame.getchannel('A').getbbox()
        if not bounds or bounds[0] <= 0 or bounds[1] <= 0 or bounds[2] >= w or bounds[3] >= h:
            raise ValueError(f'Clipped or empty current front frame: {hero} {bounds}')
        target=out/(hero+'.png');frame.save(target,optimize=True)
    entry=sprites['sprites'][hero];entry['file']='hero-portraits-current/'+hero+'.png';entry['w']=w;entry['h']=h
    metrics['sourceBodyCalibration']['heroes'][hero]['fallbackEyeY']=metrics['sourceBodyCalibration']['heroes'][hero]['attackEyeY']
    metrics['sourceBodyCalibration']['heroes'][hero]['fallbackSha256']=hashlib.sha256(target.read_bytes()).hexdigest()
    metrics['portraitHeadY'][hero]=metrics['frontCardBodyY'][hero][0]
    print(hero, bounds)
sprites_path.write_text(json.dumps(sprites,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
metrics_path.write_text(json.dumps(metrics,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
