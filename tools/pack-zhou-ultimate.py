"""Extract the chosen Zhou Yu video plates to alpha WebP. No game sprites, backgrounds or new painted FX."""
from pathlib import Path
import argparse, json
from math import hypot
import imageio_ffmpeg
from PIL import Image, ImageFilter
import numpy as np

p=argparse.ArgumentParser();p.add_argument('--sources',type=Path,default=Path('output/three-hero-ultimates/zhou-yu/reference-match-five'));p.add_argument('--out',type=Path,default=Path('output/three-hero-ultimates/zhou-yu/extraction-qa'));p.add_argument('--qa',type=Path,default=Path('output/three-hero-ultimates/zhou-yu/extraction-qa'));a=p.parse_args()

def load(n):
    it=imageio_ffmpeg.read_frames(str(a.sources/f'zhou-yu-{n:02d}-5s.mp4'),pix_fmt='rgb24'); meta=next(it); w,h=meta['size'];assert (w,h)==(864,480)
    return [Image.frombytes('RGB',(w,h),f) for f in it]
A,B=load(1),load(2)

def gate(d,width):
    q=np.clip(d/width,0,1)
    return q*q*(3-2*q)

def linear(im):return np.asarray(im,dtype=np.float32)/255

def dim_frame(frames, num, sample):
    im=frames[num]; base=frames[12]; stencil=(420,278,505,334)
    src=np.median(linear(im.crop(stencil)),axis=(0,1)); ref=np.median(linear(base.crop(stencil)),axis=(0,1));
    mult=np.clip(src/ref,.40,1.13)
    bg=Image.fromarray(np.uint8(np.clip(linear(base)*mult,0,1)*255))
    return sample(im),sample(bg)

def orient(im,origin,tip,start,w,h):
    dx,dy=tip[0]-origin[0],tip[1]-origin[1]; span=hypot(dx,dy); x,y=dx/span,dy/span
    return im.transform((w,h),Image.Transform.AFFINE,(x,-y,origin[0]+x*start+y*h/2,y,x,origin[1]+y*start-x*h/2),Image.Resampling.BICUBIC)

entries={}

def cut(name, frames, num, sample, shape, final_size, reference=None):
    src, bg=dim_frame(frames,num,sample)
    fg, back=linear(src),linear(bg)
    r,g,b=np.moveaxis(fg,-1,0); br,bg2,bb=np.moveaxis(back,-1,0)
    bright=np.maximum((r-br)*.80,(g-bg2)*.98)
    color=(r-b)-(br-bb)
    y,x=np.indices(r.shape)
    hot=np.maximum(gate(r-.76,.16)*gate(g-.50,.27),gate(g-.63,.23)*gate(r-.64,.25))
    if shape=='aim':
        loc=gate(18-np.abs(y-(r.shape[0]/2)),8)
        matte=gate(color+.018,.30)*gate(r-br-.05,.22)*loc
    elif shape=='beam':
        loc=gate(51-np.abs(y-(r.shape[0]/2)),11)
        matte=np.maximum(gate(bright-.10,.37),gate(color+.015,.19)*gate(.54-b,.38))
        # The dark-red channel consists of actual dim source pixels between the hot rails.
        painted=gate((r-g)-.10,.19)*gate(31-np.abs(y-r.shape[0]/2),8)
        matte=np.maximum(matte,painted*.95)*loc
    elif shape in {'orb','muzzle'}:
        d=np.hypot(x-r.shape[1]/2,y-r.shape[0]/2)
        matte=np.maximum(hot*gate(bright,.21),gate(color+.02,.25)*gate(17-d,7))*gate(r.shape[1]/2-d,11)
        matte*=1-.94*gate(30-x,10)*gate(y-40,10)
    elif shape=='marker':
        ring=np.hypot((x-130)/118,(y-110)/98)
        dark=np.hypot(x-133,y-76)
        rim=gate(.16-np.abs(ring-1),.073)
        center=gate(57-dark,22)
        matte=np.maximum(hot*gate(bright,.20)*np.maximum(rim,center),gate(color+.01,.21)*gate(17-dark,8))
    elif shape=='blast':
        d=np.hypot(x-136,y-130)
        # Eliminate living units from the dome via the pre-cast dark silhouettes. Recover just the continuous light.
        avg=np.mean(fg-back,axis=-1)
        halos=gate(avg-.13,.42)
        soften=lambda z,px: np.asarray(Image.fromarray(np.uint8(np.clip(z,0,1)*255)).filter(ImageFilter.GaussianBlur(px)),dtype=np.float32)/255
        safe=gate((r-.49),.36)*gate(g-.31,.47)
        hot=hot*gate(bright-.05,.32)*(1-.72*gate(.33-bg2,.16)*gate(.75-g,.23))
        matte=np.maximum(hot*.96,soften(halos*safe,7)*.76)*gate(139-d,10)
        canonical=(np.asarray(src.filter(ImageFilter.GaussianBlur(8)),dtype=np.float32)/255)
        sharper=np.clip(hot*2,0,1)[...,None]
        fg=fg*sharper+canonical*(1-sharper)
        # Do not carry over the source-02 white beam where it enters the dome. Keep the actual star/shell.
        sy=130+(136-x)*.75
        beam_mask=(1-gate(x-99,26))*gate(21-np.abs(y-sy),10)
        matte*=1-beam_mask*.97
    else: raise ValueError(shape)
    alpha=np.clip(matte,0,1)
    # Standard source-over de-matting against the dimmed clean plate; preserve sampled dark center.
    factor=np.maximum(alpha[...,None],.13)
    rgb=np.clip((fg-back*(1-factor))/factor,0,1)
    if shape in {'beam','orb','marker'}:
        near_dark=(r-g)>.10
        use=np.where(near_dark,np.clip((.48-g)*2,0,.65),0)[...,None]
        rgb=rgb*(1-use)+fg*use
    rgba=np.uint8(np.clip(np.dstack([rgb,alpha])*255+.5,0,255));rgba[rgba[:,:,3]<6]=0
    im=Image.fromarray(rgba).resize(final_size,Image.Resampling.LANCZOS)
    if im.getchannel('A').getextrema()[1]<18: return
    entries.setdefault(name,[]).append((im,num))

aim=lambda im:orient(im,(259,338),(598,111),57,190,38)
beam=lambda im:orient(im,(257,338),(594,111),40,225,116)
# Small anchor boxes avoid ever baking in the hero's body or the troop group as pixels.
orb=lambda im:im.crop((222,299,302,379))
ring=lambda im:im.crop((462,32,726,250))
blast=lambda im:im.crop((463,-11,735,261))
for i in (36,43,48,51):cut('aim',A,i,aim,'aim',(184,28))
for i in (56,59,63,67,72):cut('beam',A,i,beam,'beam',(153,66))
for i in (29,35,41,46,50):cut('orb',A,i,orb,'orb',(50,50))
for i in (53,54,56,58):cut('muzzle',A,i,orb,'muzzle',(55,55))
for i in (42,46,49,52):cut('marker',A,i,ring,'marker',(110,90))
# Exact frames from clip 02's expansion, brightest shell, and recovery. Modest width is the runtime asset size.
for i in (58,59,60,61,62,64,68,76,84,91):cut('blast',B,i,blast,'blast',(134,134))
assert set(entries)=={'aim','beam','orb','muzzle','marker','blast'}
W=512; x=y=2; row=0; placements=[]; clips={}; source={}
for name,items in entries.items():
    for img,idx in items:
        if x+img.width+2>W:x=2;y+=row+3;row=0
        clips.setdefault(name,[]).append([x,y,img.width,img.height]); source.setdefault(name,[]).append(idx)
        placements.append((img,x,y)); x+=img.width+3; row=max(row,img.height)
canvas=Image.new('RGBA',(W,y+row+2));
for img,x,y in placements:canvas.paste(img,(x,y))
a.out.mkdir(exist_ok=True,parents=True); a.qa.mkdir(exist_ok=True,parents=True)
out=a.out/'ultimate-zhou.webp';canvas.save(out,quality=70,method=6,alpha_quality=78)
assert Image.open(out).convert('RGBA').getpixel((0,0))[3]==0
(a.out/'ultimate-zhou.json').write_text(json.dumps({'clips':clips,'sourceFrames':source,'fps':24,'sources':['zhou-yu-01-5s.mp4','zhou-yu-02-5s.mp4']},separators=(',',':'))+'\n',encoding='utf-8')
canvas.save(a.qa/'rgba-atlas-proof.png'); print(canvas.size,out.stat().st_size,source)
