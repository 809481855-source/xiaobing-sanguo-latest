"""Assemble reviewed native-alpha VFX Studio flight loops without drawing new art."""
import argparse
from pathlib import Path
from statistics import median
import json

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
CELL = 128
COLS = 8
ROSTER = ('shadow', 'halberd', 'flame', 'twin', 'iron', 'jade', 'petal')
APPROVED = {
    'shadow': {'flight': [6, 7, 8, 9, 10, 11, 0, 1, 2, 3, 4, 5]},
    'iron': {'inset': 18},  # Thin generated lines in the cell gutters, not part of the sword light.
    'petal': {'flight': list(range(3, 12))},  # Remove three unrelated silhouettes before the stable petal cycle.
}


def bbox(im, threshold):
    return im.getchannel('A').point(lambda x: 255 if x >= threshold else 0).getbbox()


def normalize(frames, style, stage):
    boxes = [bbox(im, 42) for im in frames]
    assert all(boxes), (style, stage, boxes)
    centers = [((l + r) / 2, (t + b) / 2) for l, t, r, b in boxes]
    scale = min(101 / max(max(r - l, b - t) for l, t, r, b in boxes), 1.75)
    tiles = []
    sizes = []
    for im, (cx, cy) in zip(frames, centers):
        tile = Image.new('RGBA', (CELL, CELL))
        fit = im.resize((max(1, round(im.width * scale)), max(1, round(im.height * scale))), Image.Resampling.LANCZOS)
        tile.paste(fit, (round(CELL / 2 - cx * scale), round(CELL / 2 - cy * scale)))
        l, t, r, b = bbox(tile, 105)
        assert l > 0 and t > 0 and r < CELL and b < CELL, (style, stage, (l, t, r, b))
        sizes.append(((r - l) / CELL, (b - t) / CELL))
        tiles.append(tile)
    return tiles, [round(median(axis), 5) for axis in zip(*sizes)]


def read(path, inset):
    record = json.loads((path / 'image-result.json').read_text(encoding='utf-8'))
    approved = json.loads((path / 'request.json').read_text(encoding='utf-8-sig'))
    assert record['imageJob'] == approved['id'] and record['transparent'], path
    with Image.open(path / 'sheet.png') as im:
        assert im.format == 'PNG' and im.mode == 'RGBA' and im.size == (record['width'], record['height']), path
        alpha = im.getchannel('A')
        assert im.width % 4 == im.height % 4 == 0 and alpha.getextrema() == (0, 255), path
        assert alpha.histogram()[0] > .58 * im.width * im.height, path
        w, h = im.width // 4, im.height // 4
        return record, [im.crop(((i % 4) * w + inset, (i // 4) * h + inset,
                                 (i % 4 + 1) * w - inset, (i // 4 + 1) * h - inset)) for i in range(16)]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('sources', type=Path, nargs='+', help='directories containing approved source sheets')
    parser.add_argument('--only', nargs='+', choices=ROSTER, help='repack an approved subset to a preview directory')
    parser.add_argument('--out', type=Path, default=ROOT / 'assets/battle/vfx')
    args = parser.parse_args()
    row = 0
    layout = []
    styles = {}
    selected = APPROVED.copy()
    for source in args.sources:
        choices = source / 'approved-frames.json'
        if choices.is_file():
            selected.update(json.loads(choices.read_text(encoding='utf-8')))
    for style in args.only or ROSTER:
        paths = [s / style for s in args.sources if (s / style / 'sheet.png').is_file()]
        assert len(paths) == 1, (style, paths)
        choice = selected.get(style, {})
        rec, frames = read(paths[0], choice.get('inset', 0))
        lanes = {}
        for stage, default in [('flight', range(12)), ('tail', range(12, 16))]:
            indexes = choice.get(stage, list(default))
            tiles, visible = normalize([frames[j] for j in indexes], style, stage)
            assert len({im.tobytes() for im in tiles}) == len(tiles), (style, stage, 'duplicate frames')
            if stage == 'flight' and style == 'shadow':
                # Bake the reviewed crossfade into the atlas; one draw per frame on Web and WeChat.
                soft = [im.convert('RGBa') for im in tiles]
                tiles = [im for i, tile in enumerate(tiles) for im in
                         (tile, Image.blend(soft[i], soft[(i + 1) % len(soft)], .5).convert('RGBA'))]
            lanes[stage] = {'row': row, 'frames': len(tiles), 'visible': visible, 'sourceFrames': [n + 1 for n in indexes]}
            layout.extend((tile, (i % COLS) * CELL, (row + i // COLS) * CELL) for i, tile in enumerate(tiles))
            row += (len(tiles) + COLS - 1) // COLS
        styles[style] = {'imageJob': rec['imageJob'], 'model': rec['model'], 'phases': lanes}
    output = Image.new('RGBA', (COLS * CELL, row * CELL))
    for tile, x, y in layout:
        output.paste(tile, (x, y))
    args.out.mkdir(parents=True, exist_ok=True)
    stem = 'hero-skill-flight-loops'
    output.save(args.out / (stem + '.png'), optimize=True)
    metadata = {'file': stem + '.png', 'cell': CELL, 'columns': COLS, 'styles': styles}
    (args.out / (stem + '.json')).write_text(json.dumps(metadata, indent=2) + '\n', encoding='utf-8')


if __name__ == '__main__':
    main()
