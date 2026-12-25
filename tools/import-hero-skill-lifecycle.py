"""Pack the approved Studio muzzle/dissolve strips. Only repivot and grade existing pixels."""
import argparse
import json
from pathlib import Path
import re

from PIL import Image, ImageOps

CELL = 80
ROWS = {
    # VFX style: (muzzle source row, dissolve source row, ink, main, core)
    'twin': (0, 0, '#538578', '#b8eee2', '#fff4ce'),
    'iron': (1, 0, '#1c428e', '#4d91fa', '#e2faff'),
    'jade': (1, 0, '#127879', '#23c995', '#e1ffcf'),
    'thunder': (2, 1, '#542f8d', '#b969fc', '#f3e4ff'),
    'halberd': (3, 3, '#971f39', '#f44c56', '#ffd9a8'),
    'wind': (3, 2, '#14519d', '#34aef8', '#d6ffff'),
    'shadow': (1, 3, '#43225e', '#9e67ef', '#ffd7fb'),
    'petal': (3, 2, '#a93570', '#fa78b1', '#fff2f7'),
    'flame': (1, 3, '#b84024', '#f88a46', '#fff1b4'),
}
# Relative positions of the spark root, measured on the four shipped Studio cells.
MUZZLE_X = ((.49, .48, .48, .48), (.49, .29, .17, .18), (.52, .27, .23, .24), (.51, .35, .26, .31))
MUZZLE_Y = ((.51, .50, .50, .50), (.52, .53, .53, .49), (.53, .53, .51, .52), (.48, .49, .51, .55))


def source(directory):
    record = json.loads((directory / 'image-result.json').read_text(encoding='utf-8'))
    with Image.open(directory / 'sheet.png') as im:
        if (im.format != 'PNG' or im.mode != 'RGBA' or im.width % 4 or im.height % 4 or
                im.size != (record['width'], record['height']) or not record['transparent'] or
                not re.fullmatch('[a-f0-9]{32}', record['imageJob'])):
            raise ValueError(f'Not an approved RGBA Studio sheet: {directory}')
        w, h = im.width // 4, im.height // 4
        return [[im.crop((x*w, y*h, (x+1)*w, (y+1)*h)) for x in range(4)] for y in range(4)], record


def fit(row, key, pattern, palette):
    pivot = (23, CELL // 2) if key == 'muzzle' else (CELL // 2, CELL // 2)
    roots = [(frame.width * MUZZLE_X[pattern][i], frame.height * MUZZLE_Y[pattern][i])
             if key == 'muzzle' else (frame.width / 2, frame.height / 2) for i, frame in enumerate(row)]
    scale = 1.0
    for frame, (x, y) in zip(row, roots):
        alpha = frame.getchannel('A')
        box = alpha.point(lambda a: 255 if a >= 20 else 0).getbbox()
        if box is None or alpha.getextrema()[0] != 0:
            raise ValueError(f'Blank or opaque cell in {key}:{pattern}')
        for on_each_side, capacity in zip((x-box[0], y-box[1], box[2]-x, box[3]-y),
                                         (pivot[0]-3, pivot[1]-3, CELL-pivot[0]-3, CELL-pivot[1]-3)):
            if on_each_side > 0:
                scale = min(scale, capacity / on_each_side)
    ink, color, core = palette
    for frame, (x, y) in zip(row, roots):
        rgb = frame.convert('RGB')
        value = Image.blend(rgb.convert('HSV').getchannel('V'), rgb.convert('L'), .50)
        graded = ImageOps.colorize(value, ink, core, color, midpoint=171).convert('RGBA')
        graded.putalpha(frame.getchannel('A'))
        graded = graded.resize((round(frame.width*scale), round(frame.height*scale)), Image.Resampling.LANCZOS)
        cell = Image.new('RGBA', (CELL, CELL))
        cell.paste(graded, (round(pivot[0]-x*scale), round(pivot[1]-y*scale)))
        # Clear RGB in fully transparent pixels for compact lossless packaging.
        yield Image.composite(cell, Image.new('RGBA', cell.size), cell.getchannel('A').point(lambda a: 255 if a else 0))


def main():
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument('studio', type=Path, help='path containing muzzle/ and dissolve/ Studio job results')
    args.add_argument('--output', type=Path, default=Path('assets/battle/vfx'))
    arguments = args.parse_args()
    out = arguments.output
    manifest = out / 'hero-skill-sequences.json'
    data = json.loads(manifest.read_text(encoding='utf-8'))
    lifecycle = {}
    for k, key in enumerate(('muzzle', 'dissolve')):
        frames, job = source(arguments.studio / key)
        file = f'hero-skill-{key}.png'
        atlas = Image.new('RGBA', (CELL*4, CELL*len(ROWS)))
        for row, (_, profiles) in enumerate(ROWS.items()):
            index = profiles[k]
            for col, frame in enumerate(fit(frames[index], key, index, profiles[2:])):
                atlas.paste(frame, (CELL*col, CELL*row))
        atlas.save(out / file, optimize=True)
        lifecycle[key] = {'file': file, 'cell': CELL, 'frames': 4, 'rows': list(ROWS),
                          'imageJob': job['imageJob'], 'model': job['model']}
    data['lifecycle'] = lifecycle
    manifest.write_text(json.dumps(data, indent=2) + '\n', encoding='utf-8')


if __name__ == '__main__':
    main()
