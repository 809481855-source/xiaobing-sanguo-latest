"""Validate the nine source-body calibrations and render a same-foot comparison."""
import argparse
from base64 import b64encode
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
import re

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
BATTLE = ROOT / 'assets/battle'


def digest(path):
    return sha256(path.read_bytes()).hexdigest()


def place(im, anchor, scale, size=(192,212), location=(96,180), background=None):
    w,h = im.size
    sprite = im.resize((round(w*scale),round(h*scale)),Image.Resampling.LANCZOS)
    left,top = (round(p-a*scale) for p,a in zip(location,anchor))
    box=sprite.getchannel('A').getbbox()
    if not box or left+box[0]<0 or top+box[1]<0 or left+box[2]>size[0] or top+box[3]>size[1]:
        raise ValueError(f'Preview frame does not fit: {size}, {im.size}, {anchor}, {scale}, {box}')
    target=background.convert('RGBA') if background is not None else Image.new('RGBA',size,'#222a32')
    ImageDraw.Draw(target).line((4,location[1],size[0]-5,location[1]),fill='#567582',width=1)
    target.alpha_composite(sprite,(left,top))
    return target.convert('RGB')


def audit(source_dir):
    metrics=json.loads((BATTLE/'hero-metrics.json').read_bytes())
    cal=metrics['sourceBodyCalibration']
    w,h,fx,fy=(metrics['atlas'][k] for k in ('w','h','footX','footY'))
    cards=json.loads((BATTLE/'hud/manifest.json').read_bytes())['sprites']['progression-card-green']
    fts_text=(ROOT/'src/battle/hero-sprite.ts').read_text(encoding='utf8').split('export const HERO_FEET = {',1)[1].split('} as const',1)[0]
    fallback_feet={k:(int(x),int(y)) for k,x,y in re.findall(r"'(hero-[a-z-]+)': \[(\d+), (\d+)\]",fts_text)}
    hud_text=(ROOT/'src/battle/progression-hud.ts').read_text(encoding='utf8')
    zoom=float(re.search(r'const CARD_PORTRAIT_SCALE\s*=\s*([.\d]+)',hud_text)[1])
    allowance=float(re.search(r'const CARD_FALLBACK_SIDE_ALLOWANCE\s*=\s*([.\d]+)',hud_text)[1])
    output={}
    for key,mark in cal['heroes'].items():
        source=source_dir/mark['referenceFile']; attack=BATTLE/'hero-attacks'/(key[5:]+'.png'); fallback=BATTLE/'hero-portraits-current'/(key+'.png')
        for file,hash_key in ((source,'referenceSha256'),(attack,'attackSha256'),(fallback,'fallbackSha256')):
            if digest(file)!=mark[hash_key]:
                raise ValueError(f'{key}: {file.name} changed; remeasure its front pose')
        l,t,r,b=mark['referenceFrontBox']
        with Image.open(source) as im:
            assert im.size==(1200,1600) and im.mode=='RGBA'
            mother=im.crop((l-2,t-2,r+2,b+2))
        assert l<=mark['referenceFootX']<r and t<mark['referenceEyesY']<mark['referenceSoleY']<=b
        with Image.open(attack) as im:
            front=im.convert('RGBA').crop((0,4*h,w,5*h))
        with Image.open(fallback) as im:
            old_portrait=im.convert('RGBA')
        fallback_x,fallback_y=fallback_feet[key]
        target=(mark['referenceSoleY']-mark['referenceEyesY'])*cal['sourcePixelScale']*cal.get('visualSizeMultipliers',{}).get(key,1)
        atlas_scale=target/(fy-mark['attackEyeY'])
        fallback_scale=target/(fallback_y-mark['fallbackEyeY'])
        for img,(x,y),scale,is_atlas in ((front,(fx,fy),atlas_scale,True),(old_portrait,(fallback_x,fallback_y),fallback_scale,False)):
            a,c,e,g=img.getchannel('A').getbbox()
            k=zoom*scale
            left=cards['w']/2-x*k
            gap=0 if is_atlas else allowance
            if not is_atlas:
                if img.width*k<=cards['w']-4:
                    left=min(max(left,2),cards['w']-2-img.width*k)
                elif img.width*k<=cards['w']-4+2*gap:
                    left=min(max(left,2-gap),cards['w']-2+gap-img.width*k)
                else:
                    left=(cards['w']-img.width*k)/2
            bounds=(left+a*k,156+(c-y)*k,left+e*k,156+(g-y)*k)
            if not (-gap<=bounds[0]<bounds[2]<=cards['w']+gap and -gap<=bounds[1]<bounds[3]<175):
                raise ValueError(f'{key} clips the recruit card: {bounds}')
        output[key]=(mother,(mark['referenceFootX']-l+2,mark['referenceSoleY']-t+2),cal['sourcePixelScale'],front,(fx,fy),metrics['atlasScale'],atlas_scale,target)
        print(key, 'reference eye-to-sole',mark['referenceSoleY']-mark['referenceEyesY'], 'render',f'{atlas_scale/metrics["atlasScale"]:.1%}', 'logical eye-to-sole',f'{target:.2f}')
    assert len(output)==9
    return output


def write(out, report):
    out.mkdir(parents=True,exist_ok=True)
    titles=('母体原图（统一比例）','调整前（原运行比例）','调整后（同一脚线）')
    font=ImageFont.truetype('C:/Windows/Fonts/msyh.ttc',14)
    board=Image.new('RGB',(704,407),'#171d24'); d=ImageDraw.Draw(board)
    rows=[]
    for row,title in enumerate(titles):
        d.text((4,row*135+4),title,font=font,fill='white')
    for col,(hero,data) in enumerate(report.items()):
        mother,mfoot,mzoom,front,foot,before,after,target=data
        name=json.loads((BATTLE/'hero-metrics.json').read_bytes())['sourceBodyCalibration']['heroes'][hero]['referenceFile'].removesuffix('.png')
        images=[]
        for row,(sprite,anchor,scale) in enumerate(((mother,mfoot,mzoom),(front,foot,before),(front,foot,after))):
            # One preview zoom per layout, not per hero. The HTML is a larger
            # version of the same data using the exact live world ratios.
            thumb=place(sprite,anchor,scale*.46,size=(77,103),location=(38,91))
            x=col*78+1;y=row*135+24
            board.paste(thumb,(x,y));d.text((x+19,y+97),name,font=font,fill='#e7eaf0')
            stream=BytesIO();place(sprite,anchor,scale).save(stream,'WEBP',lossless=True,method=4)
            images.append('<img alt="'+titles[row]+'" src="data:image/webp;base64,'+b64encode(stream.getvalue()).decode()+'">')
        rows.append('<article><h2>'+name+'</h2>'+''.join(images)+f'<small>调整后眼线到脚线：{target:.1f} 游戏逻辑像素</small></article>')
    board.save(out/'同脚线尺寸对照.jpg',quality=85,optimize=True)
    (out/'九位武将母体尺寸对照.html').write_text('''<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>九位武将母体尺寸对照</title><style>body{background:#171d24;color:#eee;font:16px system-ui;margin:20px auto;max-width:900px;padding:0 12px}article{display:grid;grid-template-columns:80px repeat(3,minmax(0,1fr));align-items:center;gap:6px;margin:12px 0}img{width:100%;max-width:192px}small{grid-column:2/-1;color:#bac9dc}</style><h1>九位武将母体尺寸对照</h1><p>每行从左到右：用户母体、校准前、校准后。三列共用脚线和显示倍率，武器和头饰不参与本体缩放。</p>'''+''.join(rows),encoding='utf8')


def write_latest(out, report):
    """Nine current game poses only, using one display zoom and one foot line per row."""
    cal=json.loads((BATTLE/'hero-metrics.json').read_bytes())['sourceBodyCalibration']
    with Image.open(BATTLE/'backgrounds/camp.jpg') as im:
        w,h=im.size
        terrain=im.crop((w//3,h//2,w*2//3,h*3//4)).resize((222,156),Image.Resampling.LANCZOS)
    board=Image.new('RGB',(704,614),'#191f26'); d=ImageDraw.Draw(board)
    title=ImageFont.truetype('C:/Windows/Fonts/msyh.ttc',23)
    font=ImageFont.truetype('C:/Windows/Fonts/msyh.ttc',15)
    d.text((12,9),'九位武将 · 最新游戏尺寸',font=title,fill='#fff3df')
    d.text((12,41),'正面准备帧 · 同一脚线 · 保留现有大小，等比绘制',font=font,fill='#c1c9d0')
    for i,(hero,(_,_,_,front,foot,_,runtime,_)) in enumerate(report.items()):
        x=10+(i%3)*231; y=70+(i//3)*179
        name=cal['heroes'][hero]['referenceFile'].removesuffix('.png')
        delta=cal.get('visualSizeMultipliers',{}).get(hero,1)-1
        tile=place(front,foot,runtime*.83,size=(222,156),location=(111,137),background=terrain)
        board.paste(tile,(x,y+21))
        d.text((x+3,y+1),name,font=font,fill='#f5f5f5')
        if delta:
            d.text((x+150,y+1),f'{delta:+.0%}',font=font,fill='#f6c578')
    board.save(out/'九位武将最新效果图.jpg',quality=86,optimize=True)


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source_dir',type=Path,help='User-confirmed directory containing the nine PNGs')
    parser.add_argument('--output',type=Path,help='Optional comparison output directory; never modifies source PNGs')
    args=parser.parse_args()
    result=audit(args.source_dir)
    if args.output:
        write(args.output,result)
        write_latest(args.output,result)
