from PIL import Image, ImageDraw, ImageFilter
from pathlib import Path
import math, random
ROOT = Path(__file__).resolve().parents[1]
A=ROOT/'assets/battle'; OUT=ROOT/'assets/login'; OUT.mkdir(exist_ok=True)
W,H=720,1600
PALETTES=[((255,220,150),(230,112,70),(121,52,45)),((255,215,150),(196,89,75),(88,49,56)),((255,227,159),(184,137,91),(83,79,64))]
def poly(d, pts, fill, outline='#794a33', width=7): d.polygon(pts,fill=fill); d.line(pts+[pts[0]],fill=outline,width=width,joint='curve')
def put(im,name,x,y,w,flip=False,angle=0):
    a=Image.open(A/(name+'.png')).convert('RGBA'); a=a.resize((w,round(a.height*w/a.width)),Image.Resampling.LANCZOS)
    if flip: a=a.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
    if angle: a=a.rotate(angle,Image.Resampling.BICUBIC,expand=True)
    im.alpha_composite(a,(round(x-a.width/2), round(y-a.height)))
def make(n):
    rng=random.Random(408+n); top,mid,bottom=PALETTES[n]; im=Image.new('RGBA',(W,H)); p=im.load()
    for y in range(H):
      q=y/(H-1); a,b,t=(top,mid,q/.62) if q<.62 else (mid,bottom,(q-.62)/.38)
      color=tuple(round(x*(1-t)+z*t) for x,z in zip(a,b))+(255,)
      for x in range(W): p[x,y]=color
    d=ImageDraw.Draw(im,'RGBA'); cx,cy=([360,360,360][n], [510,540,500][n]);
    for radius in range(310,100,-9):
      alpha=8 if radius>160 else 5; d.ellipse((cx-radius,cy-radius,cx+radius,cy+radius),fill=(255,240,185,alpha))
    d.ellipse((210,350,510,650),fill=(255,231,169,180),outline=(124,72,49,90),width=5)
    for i in range(13):
      angle=math.pi*2*i/13; x=cx+math.cos(angle)*240; y=cy+math.sin(angle)*240
      d.line((cx+math.cos(angle)*175,cy+math.sin(angle)*175,x,y), fill=(255,232,180,90),width=6)
    poly(d,[(-20,860),(115,685),(210,803),(323,651),(451,811),(578,681),(750,845),(750,1120),(-20,1120)],(146,89,69,150), '#a06449',5)
    poly(d,[(-20,1045),(97,875),(173,922),(252,822),(350,936),(466,842),(561,965),(651,863),(750,1015),(750,1250),(-20,1250)],(184,105,69,255),'#8b5138',6)
    # fortress silhouette and towers, like the original cart's castle crenellations
    for bx,bw,bh in [(15,118,198),(582,125,230)]:
      by=1050-bh; d.rectangle((bx,by,bx+bw,1085), fill='#c98b65',outline='#754831',width=7)
      for k in range(3):
        xx=bx+8+k*(bw-24)//3; d.rectangle((xx,by-22,xx+22,by+14),fill='#db9c70',outline='#754831',width=5)
      d.rectangle((bx+43,by+70,bx+72,by+113), fill='#744a3c',outline='#754831',width=5)
    # banners are behind every character
    for bx,sgn,color in [(86,1,'#b95443'),(635,-1,'#788443')]:
      d.line((bx,570,bx,1040),fill='#69452f',width=12); d.ellipse((bx-9,555,bx+9,573),fill='#f5c973',outline='#69452f',width=4)
      poly(d,[(bx,590),(bx+sgn*105,615),(bx+sgn*87,707),(bx,681)],color,'#704630',6)
      d.line((bx+sgn*17,620,bx+sgn*69,635),fill='#e8c48b',width=5)
    d.ellipse((-110,1060,830,1770),fill=(227,155,96,255),outline=(116,69,45,180),width=8)
    for i in range(14):
      x=rng.randrange(10,710); y=rng.randrange(1030,1510); rr=rng.randrange(4,10)
      d.ellipse((x-rr,y-rr//2,x+rr,y+rr//2),fill=(117,72,48,95))
    if n==0:
      for x,y,t in [(80,1120,'ally-lancer'),(642,1125,'ally-archer'),(130,1230,'ally-guard'),(590,1240,'ally-cavalry')]: put(im,t,x,y,100,flip=x>360)
      put(im,'cart-ally',360,1300,520); put(im,'hero-liu-bei',360,1110,198)
      put(im,'hero-guan-yu',125,1400,185); put(im,'hero-zhang-fei',590,1400,192,flip=True)
    elif n==1:
      for x,y,t in [(65,1170,'ally-lancer'),(655,1170,'enemy-lancer'),(150,1270,'ally-cavalry'),(570,1270,'enemy-cavalry')]: put(im,t,x,y,95,flip=x>360)
      put(im,'cart-enemy',520,1240,360,flip=True,angle=-5); put(im,'hero-cao-cao',520,1065,166)
      put(im,'cart-ally',230,1330,400,angle=4); put(im,'hero-liu-bei',230,1150,177)
      d=ImageDraw.Draw(im,'RGBA'); poly(d,[(355,1020),(377,1077),(432,1081),(390,1116),(405,1168),(355,1135),(308,1163),(321,1111),(281,1080),(335,1075)],(255,218,116,235),'#bb6b3e',5)
    else:
      for x,y,t in [(90,1210,'ally-guard'),(640,1210,'ally-lancer'),(165,1310,'ally-cavalry'),(560,1310,'ally-archer')]: put(im,t,x,y,90,flip=x>360)
      put(im,'cart-ally',360,1300,440); put(im,'hero-zhuge-liang',360,1090,188)
      put(im,'hero-guan-yu',150,1395,197); put(im,'hero-zhang-fei',570,1395,197,flip=True)
      put(im,'hero-zhou-yu',260,1455,145); put(im,'hero-diao-chan',460,1455,145,flip=True)
    # Dark base improves button contrast without baking interactive UI into the art.
    shade=Image.new('RGBA',(W,H)); sd=ImageDraw.Draw(shade)
    for y in range(1370,H): sd.line((0,y,W,y),fill=(54,30,24,round(165*(y-1370)/(H-1370))))
    im=Image.alpha_composite(im,shade).convert('RGB'); im.save(OUT/f'login-{n+1}.jpg',quality=91,subsampling=0,optimize=True)
    im.save(OUT/f'login-{n+1}.png',optimize=True)
for i in range(3): make(i)
