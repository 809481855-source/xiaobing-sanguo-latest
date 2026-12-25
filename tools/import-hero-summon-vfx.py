"""Pack the VFX Studio green summon frames without drawing replacement art."""
import argparse
import json
from pathlib import Path

from PIL import Image

CELL = 112
RIM_BOXES = (
    ((26, 88, 232, 186), (22, 88, 236, 186), (17, 87, 240, 186), (15, 84, 241, 188)),
    ((20, 85, 236, 187), (18, 81, 238, 191), (18, 84, 239, 188), (19, 84, 239, 188)),
)


def build(directory: Path, output: Path):
    metadata = json.loads((directory / 'image-result.json').read_text(encoding='utf-8'))
    with Image.open(directory / 'sheet.png') as source:
        if (source.format != 'PNG' or source.mode != 'RGBA' or source.size != (1024, 1024)
                or source.getchannel('A').getextrema() != (0, 255) or not metadata['transparent']
                or metadata['imageJob'] != 'f393a4e8c85e4d088724136b6918d241'):
            raise ValueError('Expected the reviewed native-alpha green summon sheet')
        atlas = Image.new('RGBA', (CELL * 4, CELL * 3))
        # The extra source flare row stays in the Studio draft: the approved sweep uses no spikes.
        for strip, row in enumerate((0, 1, 3)):
            for col in range(4):
                tile = source.crop((col*256, row*256, (col+1)*256, (row+1)*256))
                if tile.getchannel('A').point(lambda a: 255 if a >= 24 else 0).getbbox() is None:
                    raise ValueError(f'Missing frame at row {row}, column {col}')
                if row < 2:
                    # Normalize painted ring to the shared pad projection. No ring is drawn by this script.
                    ring = tile.crop(RIM_BOXES[row][col]).resize((96, 64), Image.Resampling.LANCZOS)
                    atlas.paste(ring, (col*CELL + 8, strip*CELL + 24))
                else:
                    fixed = tile.crop((12, 68, 245, 196)).resize((99, 63), Image.Resampling.LANCZOS)
                    atlas.paste(fixed, (col*CELL + 6, strip*CELL + 26))
    atlas.save(output, optimize=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path, help='approved green Studio job folder with sheet.png')
    parser.add_argument('--output', type=Path, required=True, help='staging path for the legacy Studio atlas (gold upgrade source)')
    options = parser.parse_args()
    build(options.source, options.output)
