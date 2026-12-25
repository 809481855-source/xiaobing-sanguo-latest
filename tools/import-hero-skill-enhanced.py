"""Repack the four approved 4x4 native-alpha Studio sheets for the enhanced hero effects."""
import argparse
import json
from pathlib import Path
from statistics import median

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
SOURCES = {
    'twin': ('twin', 'c29a2e4c8a724559949f778000f62853'),
    'iron': ('iron', '97bb4ba2030a42d39285ed9f38c60ca8'),
    'shadow': ('shadow', '9b955abe20294d33985601fe618ce7fa'),
    'flame': ('flame-clean', '2317f3b7521740f89aec2b9685e8ed39'),
}
PHASES = ('muzzle', 'flight', 'hit', 'dissolve')
CELL = 128
FRAMES = 4
FILE = 'hero-skill-enhanced'


def bounds(im, threshold):
    return im.getchannel('A').point(lambda a: 255 if a >= threshold else 0).getbbox()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path, help='directory containing the approved Studio sheets and image-result.json files')
    parser.add_argument('--out', type=Path, default=ROOT / 'assets/battle/vfx')
    args = parser.parse_args()
    atlas = Image.new('RGBA', (FRAMES * CELL, len(SOURCES) * len(PHASES) * CELL))
    styles = {}
    for style, (directory, job) in SOURCES.items():
        path = args.source / directory
        record = json.loads((path / 'image-result.json').read_text(encoding='utf-8'))
        assert record['imageJob'] == job and record['transparent'], (style, record)
        phases = {}
        with Image.open(path / 'sheet.png') as source:
            assert source.mode == 'RGBA' and source.format == 'PNG' and source.size == (record['width'], record['height'])
            assert source.width % FRAMES == 0 and source.height % len(PHASES) == 0
            assert source.getchannel('A').getextrema() == (0, 255)
            assert source.getchannel('A').histogram()[0] > .55 * source.width * source.height
            w, h = source.width // FRAMES, source.height // len(PHASES)
            for j, phase in enumerate(PHASES):
                row = len(styles) * len(PHASES) + j
                frames = [source.crop((x * w, j * h, (x + 1) * w, (j + 1) * h)) for x in range(FRAMES)]
                boxes = [bounds(frame, 35) for frame in frames]
                assert all(boxes), (style, phase, boxes)
                centers = [((x0 + x1) / 2, (y0 + y1) / 2) for x0, y0, x1, y1 in boxes]
                if phase == 'hit':
                    # Preserve the real movement of the shards about one shared impact point.
                    centers = [tuple(map(median, zip(*centers[:2])))] * FRAMES
                reach = max(max(x - x0, x1 - x, y - y0, y1 - y) for (x, y), (x0, y0, x1, y1) in zip(centers, boxes))
                scale = min(99 / (2 * reach), 1.7)
                sizes = []
                for i, (frame, (cx, cy)) in enumerate(zip(frames, centers)):
                    tile = Image.new('RGBA', (CELL, CELL))
                    fit = frame.resize((max(1, round(w * scale)), max(1, round(h * scale))), Image.Resampling.LANCZOS)
                    tile.paste(fit, (round(CELL / 2 - cx * scale), round(CELL / 2 - cy * scale)))
                    atlas.paste(tile, (i * CELL, row * CELL))
                    x0, y0, x1, y1 = bounds(tile, 100)
                    sizes.append(((x1 - x0) / CELL, (y1 - y0) / CELL))
                phases[phase] = {'row': row, 'visible': [round(median(axis), 4) for axis in zip(*sizes)]}
        styles[style] = {'imageJob': job, 'model': record['model'], 'phases': phases}
    args.out.mkdir(parents=True, exist_ok=True)
    atlas.save(args.out / f'{FILE}.png', optimize=True)
    metadata = {'file': f'{FILE}.png', 'cell': CELL, 'frames': FRAMES, 'styles': styles}
    (args.out / f'{FILE}.json').write_text(json.dumps(metadata, indent=2) + '\n', encoding='utf-8')


if __name__ == '__main__':
    main()
