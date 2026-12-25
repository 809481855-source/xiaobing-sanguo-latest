"""Pack the approved transparent VFX Studio sheet for the scientist boss.

py -3.12 tools/import-scientist-blink.py output/scientist-black-hole
"""
import argparse
import json
from pathlib import Path

from PIL import Image

JOB = 'ba8c8705ffc04beaaff798a86a4599c1'
CELL = 144
PIVOTS = [(131, 133), (128, 138), (130, 137), (128, 139),
          (130, 131), (131, 127), (127, 132), (121, 132),
          (131, 128), (134, 127), (124, 123), (125, 133),
          (143, 129), (129, 128), (135, 151), (127, 143)]
DESTINATION = Path(__file__).resolve().parents[1] / 'assets/story/scientist-black-hole.png'


def build(directory: Path, output: Path):
    metadata = json.loads((directory / 'image-result.json').read_text(encoding='utf-8-sig'))
    if metadata['id'] != JOB or not metadata['transparent']:
        raise ValueError('Wrong VFX Studio job or missing native alpha')
    with Image.open(directory / 'sheet.png') as source:
        if source.size != (1024, 1024) or source.format != 'PNG' or source.mode != 'RGBA':
            raise ValueError('Expected the reviewed 4x4 RGBA sheet')
        atlas = Image.new('RGBA', (CELL * 4, CELL * 4))
        for i, (px, py) in enumerate(PIVOTS):
            x, y = (i % 4) * 256, (i // 4) * 256
            tile = source.crop((x, y, x + 256, y + 256))
            bounds = tile.getchannel('A').getbbox()
            if not bounds or 0 in bounds or 256 in bounds:
                raise ValueError(f'Frame {i} is empty or bleeds into a neighboring cell')
            if i == 12:
                # The Studio slash is diagonal. Align the art to right so runtime rotates all directions consistently.
                tile = tile.rotate(34, Image.Resampling.BICUBIC, center=(px, py))
            # Recenter all painted pivots at pixel 72 without clipping remaining faint sparks.
            sample = tile.crop((px - 141, py - 141, px + 141, py + 141))
            frame = sample.resize((CELL, CELL), Image.Resampling.LANCZOS)
            atlas.paste(frame, ((i % 4) * CELL, (i // 4) * CELL))
    atlas.save(output, optimize=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('--output', type=Path, default=DESTINATION)
    args = parser.parse_args()
    build(args.source, args.output)
