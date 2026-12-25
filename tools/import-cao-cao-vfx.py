from pathlib import Path
from PIL import Image

root = Path(__file__).resolve().parents[1]
source = root / 'output/cao-cao-redesign'
target = root / 'assets/battle/vfx'
target.mkdir(parents=True, exist_ok=True)
for name, filename, mode in [('style-flight-sheet.png','cao-cao-flight.png','flight'), ('style-impact-sheet.png','cao-cao-impact.png','impact')]:
    original = Image.open(source / name).convert('RGBA')
    expected = (1024,1024) if mode == 'flight' else (1424,800)
    if original.size != expected or original.getpixel((0,0))[3] != 0:
        raise ValueError(f'Unexpected source dimensions or alpha: {name} {original.size}')
    atlas = Image.new('RGBA',(512,512))
    for i in range(16):
        x,y=i%4,i//4
        box = (x*256,y*256,(x+1)*256,(y+1)*256) if mode == 'flight' else (x*356+78,y*200,x*356+278,(y+1)*200)
        frame = original.crop(box).resize((128,128),Image.Resampling.LANCZOS)
        atlas.paste(frame,(x*128,y*128))
    atlas.save(target / filename,optimize=True)
    print(filename, (target / filename).stat().st_size)
