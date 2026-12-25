"""Split the user's accepted effect-only video into independent, actor-free RGBA clips."""
from pathlib import Path
import argparse, hashlib, json
from math import hypot
import numpy as np
from PIL import Image

p=argparse.ArgumentParser();p.add_argument('--input',type=Path,default=Path('output/three-hero-ultimates/zhou-yu/transparent-video-brief/rgba-frames'));p.add_argument('--out',type=Path,default=Path('output/three-hero-ultimates/zhou-yu/transparent-video-brief/split-qa'));p.add_argument('--authored-ring',type=Path);a=p.parse_args();a.out.mkdir(parents=True,exist_ok=True)
frames={}; manifest={'clips':{},'sourceFrames':{},'fps':24,'source':'c7c87ce1225e4f2fbce63bc96969b49b','frameHashes':{}}

def get(i):
 if i not in frames:
  f=a.input/f'frame_{i:04}.png'; im=Image.open(f).convert('RGBA');assert im.size==(864,480);frames[i]=im;manifest['frameHashes'][f.name]=hashlib.sha256(f.read_bytes()).hexdigest()
 return frames[i]

def smooth(t):q=np.clip(t,0,1);return q*q*(3-2*q)
def shape(im, from_pt, to_pt, x0, width, height):
 dx,dy=to_pt[0]-from_pt[0],to_pt[1]-from_pt[1];r=hypot(dx,dy); x,y=dx/r,dy/r
 return im.transform((width,height),Image.Transform.AFFINE,(x,-y,from_pt[0]+x*x0+y*height/2,y,x,from_pt[1]+y*x0-x*height/2),Image.Resampling.BICUBIC)

def with_alpha(im,mask):
 z=np.array(im);z[:,:,3]=np.uint8(z[:,:,3]*np.clip(mask,0,1)+.5);z[z[:,:,3]<3]=0;return Image.fromarray(z)

pieces={}
for key,nums in {'aim':[15,25,37,41],'orb':[15,22,30,37,41],'muzzle':[42,44,46,49], 'beam':[47,51,55,58,60], 'marker':[21,30,39], 'blast':[86,87,88,90,92,95,98,101,104,108]}.items():
 for n in nums:
  im=get(n)
  if key in ('aim','beam'):
   if key=='aim':
    fx=shape(im,(195,320),(607,151),39,267,67); y,x=np.indices((67,267));mask=smooth((34-np.abs(y-33))/4); size=(184,30)
   else:
    fx=shape(im,(194,320),(619,153),63,225,93); y,x=np.indices((93,225));mask=smooth((47-np.abs(y-46))/9); size=(188,68)
  elif key in ('orb','muzzle'):
   bx,by=(195,320) if key=='orb' else (199,321); pad=45 if key=='orb' else 53
   fx=im.crop((bx-pad,by-pad,bx+pad,by+pad)); y,x=np.indices((pad*2,pad*2)); mask=smooth((pad-np.hypot(x-pad,y-pad))/7)
   # Reject the outgoing thin ray / flight shaft while retaining the actual flash edge.
   if key=='orb':mask*=1-.96*smooth((x-pad-24)/12)*smooth((14-np.abs(y-pad+(x-pad)*.42))/6)
   else:mask*=1-.98*smooth((x-pad-22)/17)*smooth((23-np.abs(y-pad+(x-pad)*.38))/11)
   size=(60,60)
  elif key=='marker':
   if a.authored_ring: continue
   fx=im.crop((482,65,734,265)); y,x=np.indices((200,252)); d=np.hypot((x-126)/111,(y-98)/91)
   mask=smooth((.20-np.abs(d-1))/.13)
   # Remove the line where it crosses the authored ellipse. A separately regenerated version will replace this provisional warning.
   mask*=1-.98*smooth((58-x)/29)*smooth((y-105)/28)
   size=(130,104)
  else:
   box=(415,-22,809,362);fx=im.crop(box); y,x=np.indices((384,394)); d=np.hypot(x-197,y-186)
   dat=np.asarray(fx,dtype=np.float32)/255; old=np.asarray(get(55).crop(box),dtype=np.float32)/255
   present=dat[:,:,:3]*dat[:,:,3,None]; base=old[:,:,:3]*old[:,:,3,None]
   similar=smooth((np.sum(np.maximum(present-base,0),axis=2)-.04)/.39)
   guide_y=186-(x-197)*.394
   incoming=(1-smooth((x-160)/38))*smooth((32-np.abs(y-guide_y))/16)
   # Keep the actual star even while its left rays briefly overlap the source beam.
   if n<=81:mask=smooth((188-d)/26)*(1-.995*incoming*(1-similar))
   else:mask=smooth((188-d)/26)*(1-.97*incoming*smooth((d-69)/48))
   size=(160,156)
  if key=='aim':
   # Amp actual guide pixels so thin dim lines survive the mobile resample, without drawing any lines.
   gain=np.array(fx).astype(np.float32); gain[:,:,3]=np.minimum(gain[:,:,3]*1.46,255)
   gain[:,:,0]=np.minimum(gain[:,:,0]*1.13,255)
   fx=Image.fromarray(np.uint8(gain+.5))
  cut=with_alpha(fx,mask).resize(size,Image.Resampling.LANCZOS)
  if cut.getchannel('A').getextrema()[1]<=10:continue
  pieces.setdefault(key,[]).append((cut,n))
if a.authored_ring:
 img=Image.open(a.authored_ring).convert('RGBA'); assert img.size==(1344,756)
 for i,(x,y) in enumerate([(170,375),(171,377),(174,377),(169,376)]):
  axis=i*336+x; cut=img.crop((axis-122,y-100,axis+122,y+100)); q=np.asarray(cut,dtype=np.float32)/255
  luma=q[:,:,0]*.2126+q[:,:,1]*.7152+q[:,:,2]*.0722
  # Preserve the regenerated ring's sharp central line and reduce the thick painted glow shoulders.
  graded=with_alpha(cut,.24+.76*smooth((luma-.77)/.17))
  pieces.setdefault('marker',[]).append((graded.resize((144,118),Image.Resampling.LANCZOS),i))
 manifest['independentMarker']={'file':a.authored_ring.name,'studio':'a068cc862cba4fac91fb7e86f9d20fd6','sha256':hashlib.sha256(a.authored_ring.read_bytes()).hexdigest()}
assert set(pieces)=={'aim','orb','muzzle','beam','marker','blast'}
x=y=2; row=0; placed=[]; W=512
for name,items in pieces.items():
 for im,i in items:
  if x+im.width+2>W:x=2;y+=row+4;row=0
  manifest['clips'].setdefault(name,[]).append([x,y,im.width,im.height]);manifest['sourceFrames'].setdefault(name,[]).append(i)
  placed.append((im,x,y));row=max(row,im.height);x+=im.width+4
atlas=Image.new('RGBA',(W,y+row+2))
for im,x,y in placed: atlas.paste(im,(x,y))
proof=a.out/'zhou-reborn-layer-proof.png';atlas.save(proof)
webp=a.out/'ultimate-zhou.webp';atlas.save(webp,quality=73,alpha_quality=82,method=6)
(a.out/'ultimate-zhou.json').write_text(json.dumps(manifest,separators=(',',':'))+'\n',encoding='utf-8')
print(atlas.size,webp.stat().st_size,manifest['sourceFrames'])
