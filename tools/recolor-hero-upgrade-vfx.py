"""Create the golden upgrade variant of the approved Studio summon clips; change hue only."""
import argparse
from pathlib import Path

from PIL import Image

hud = Path(__file__).resolve().parents[1] / 'assets' / 'battle' / 'hud'
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('source', type=Path, help='legacy atlas staged by import-hero-summon-vfx.py')
args = parser.parse_args()
with Image.open(args.source) as source:
    hue, saturation, value = source.convert('RGB').convert('HSV').split()
    # Map the emerald band to golden yellow, retaining bright cores, contrast and the exact alpha silhouette.
    gold = hue.point(lambda h: max(24, min(38, round(32 + .37 * (h - 94)))))
    recolored = Image.merge('HSV', (gold, saturation, value)).convert('RGBA')
    mask = source.getchannel('A')
    recolored.putalpha(mask)
    # The untouched transparent pixels retain their original RGB too.
    recolored = Image.composite(recolored, source, mask.point(lambda a: 255 if a else 0))
    assert recolored.size == source.size and recolored.getchannel('A').tobytes() == mask.tobytes()
    recolored.save(hud / 'hero-upgrade-fx.png', optimize=True)
