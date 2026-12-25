"""Repack the exact approved rotation-24-review source frames for runtime.

This reproduces preview/guan-yu-ultimate/rotation-24-review/spin-24-preview.png:
24 Studio-derived vortex-phase RGBA frames, 192px cells and 1px inset in a
194px pitch. Do not replace this with the separate alive-v2 video sequence.
"""
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / 'preview/guan-yu-ultimate/vortex-phase/frames'
OUTPUT = ROOT / 'assets/battle/vfx/ultimate-guan-tornado.png'
paths = sorted(SOURCE.glob('*.png'))
assert len(paths) == 24
atlas = Image.new('RGBA', (970, 970))
for index, path in enumerate(paths):
    image = Image.open(path).convert('RGBA').resize((192, 192), Image.Resampling.LANCZOS)
    atlas.alpha_composite(image, ((index % 5) * 194 + 1, (index // 5) * 194 + 1))
atlas.save(OUTPUT, optimize=True)
print(f'{OUTPUT}: {len(paths)} original approved frames')
