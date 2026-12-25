from pathlib import Path
from PIL import Image, ImageOps, ImageChops

root = Path(__file__).resolve().parents[1]
source = root / 'output/liu-bei-cross-vfx/single-slash-sheet.png'
out = root / 'assets/battle/vfx/liu-bei-cross.png'
image = Image.open(source).convert('RGBA')
if image.size != (1024, 1024) or image.getpixel((0, 0))[3] != 0:
    raise ValueError(f'Unexpected Studio source size or transparency: {image.size}')
# Select every output RGB value from the original in-game Liu Bei flight
# frames, rather than guessing a new gold or altering their alpha.
original = Image.open(root / 'assets/battle/vfx/hero-skill-flight-loops.png').convert('RGBA')
reference = original.crop((0, 1280, 1024, 1536))
palette = sorted(((int(.2126*r + .7152*g + .0722*b), (r,g,b))
                  for r,g,b,a in reference.getdata() if a > 220), key=lambda value: value[0])
if not palette:
    raise ValueError('Original Liu Bei flight palette is empty')
anchors = [(0, 0), (157, .05), (176, .15), (190, .30), (207, .50),
           (227, .70), (247, .85), (254, .95), (255, 1)]
def original_color(luminance):
    for (x0, q0), (x1, q1) in zip(anchors, anchors[1:]):
        if luminance <= x1:
            q = q0 + (q1-q0) * max(0, min(1, (luminance-x0)/(x1-x0)))
            return palette[round(q * (len(palette)-1))][1]
    return palette[-1][1]

atlas = Image.new('RGBA', (512, 512))
for i in range(16):
    x, y = i % 4 * 256, i // 4 * 256
    slash = image.crop((x, y, x + 256, y + 256)).resize((128, 128), Image.Resampling.LANCZOS)
    # Two Studio-authored slashes, not a drawn X glyph. A mirrored copy forms
    # the second slash; reflection of the result aligns all four tips equally.
    cross = Image.alpha_composite(slash, ImageOps.mirror(slash))
    cross = ImageChops.lighter(cross, ImageOps.flip(cross))
    cross = ImageChops.lighter(cross, ImageOps.mirror(cross))
    pixels = cross.load()
    for py in range(128):
        for px in range(128):
            r, g, b, alpha = pixels[px, py]
            distance = max(abs(px - 63.5), abs(py - 63.5)) / 63.5
            tint = 1 - .52 * min(1, max(0, (distance - .20) / .8))
            if alpha:
                luminance = int((.2126*r + .7152*g + .0722*b) * tint)
                r, g, b = original_color(luminance)
            pixels[px, py] = (r, g, b, alpha)
    atlas.paste(cross, (i % 4 * 128, i // 4 * 128))
atlas.save(out, optimize=True)
print(f'{out}: {out.stat().st_size} bytes')
