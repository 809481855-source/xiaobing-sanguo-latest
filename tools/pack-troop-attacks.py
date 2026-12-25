"""Pack reviewed VFX Studio troop sheets. Uses the same alpha/cel extraction as heroes.

Usage: py -3.12 tools/pack-troop-attacks.py docs/troop-attack-review.json <source-dir> [--fetch]
Pillow, NumPy and SciPy are needed. Teams share identical geometry; the enemy
palette is derived from the aligned ally/enemy walking art, not generated twice.
"""
import argparse
import json
from pathlib import Path
import re
import runpy
from urllib.request import urlopen

import numpy as np
from PIL import Image
from scipy.spatial import cKDTree

ROOT = Path(__file__).resolve().parents[1]
DEST = ROOT / 'assets/battle/troop-attacks'
SOURCE = ROOT / 'assets/battle/troop-motion'
ACTOR = runpy.run_path(str(Path(__file__).with_name('pack-hero-attacks.py')))
DIRECTIONS = ACTOR['DIRECTIONS']
extract_cels = ACTOR['extract_cels']
head_landmark = ACTOR['head_landmark']


def color_transfer(kind, image):
    """Interpolate the color delta in the original paired art, preserving alpha exactly."""
    def rest(team):
        with Image.open(SOURCE / f'{team}-{kind}.png') as im:
            return np.asarray(im.crop((0, 0, im.width // 9, im.height)).convert('RGBA'))
    ally, enemy = rest('ally'), rest('enemy')
    valid = (ally[:, :, 3] > 215) & (enemy[:, :, 3] > 215)
    sample = ally[valid, :3].astype(float)
    delta = enemy[valid, :3].astype(float) - sample
    # Aggregate duplicates so the result does not depend on how often a color appears.
    colors, inverse, counts = np.unique(sample, axis=0, return_inverse=True, return_counts=True)
    mapping = np.zeros_like(colors)
    np.add.at(mapping, inverse, delta)
    mapping /= counts[:, None]
    palette = np.asarray(image.getpalette('RGBA'), dtype=float).reshape(-1, 4)
    input_colors = palette[:, :3]
    distance, nearest = cKDTree(colors).query(input_colors, k=8)
    weights = 1 / (3 + distance) ** 2
    change = (mapping[nearest] * weights[:, :, None]).sum(axis=1) / weights.sum(axis=1)[:, None]
    # Avoid unexpected tinting well outside the original palette.
    certainty = np.clip((70 - distance[:, 0]) / 35, 0, 1)
    output = image.copy()
    palette[:, :3] = np.round(np.clip(input_colors + certainty[:, None] * change, 0, 255))
    output.putpalette(palette.astype('uint8').ravel().tolist(), rawmode='RGBA')
    assert np.array_equal(np.asarray(output.convert('RGBA'))[:, :, 3], np.asarray(image.convert('RGBA'))[:, :, 3])
    return output


def render(im, foot, head, width_ratio, settings):
    a = settings['atlas']
    ax, ay = foot
    if not 0 <= ax < im.width or not 0 <= head < ay <= im.height:
        raise ValueError('Invalid crown or foot landmark')
    sy = settings['bodyHeight'] / (ay - head)
    sx = sy * width_ratio
    ink = im.resize((round(im.width * sx), round(im.height * sy)), Image.Resampling.LANCZOS)
    x, y = round(a['footX'] - ax*sx), round(a['footY'] - ay*sy)
    left, top, right, bottom = ink.getchannel('A').getbbox()
    if min(x+left, y+top, a['w']-x-right, a['h']-y-bottom) < 2:
        raise ValueError(f'Out of frame: {(x + left, y + top, x + right, y + bottom)}')
    tile = Image.new('RGBA', (a['w'], a['h']))
    tile.alpha_composite(ink, (x, y))
    return tile


def ensure_source(path, job, fetch):
    if fetch and not path.exists():
        with urlopen(f'http://127.0.0.1:8767/api/image/file/{job}', timeout=30) as response:
            blob = response.read(16 * 1024 * 1024 + 1)
        if len(blob) > 16 * 1024 * 1024 or not blob.startswith(b'\x89PNG\r\n\x1a\n'):
            raise ValueError(f'{job}: expected a VFX Studio PNG under 16 MiB')
        path.write_bytes(blob)


def pack(review, source_dir, fetch):
    manifest = json.loads((DEST / 'manifest.json').read_text(encoding='utf8'))
    if review.keys() != manifest['legacy'].keys():
        raise ValueError('Expected all four troop types and no unknown type')
    a = manifest['atlas']
    atlases, entries = {}, {}
    for kind, directions in review.items():
        if directions.keys() != set(DIRECTIONS):
            raise ValueError(f'{kind}: expected all eight directions')
        atlas = Image.new('RGBA', (a['w'] * a['columns'], a['h'] * len(DIRECTIONS)))
        jobs, cache = set(), {}
        for row, facing in enumerate(DIRECTIONS):
            e = directions[facing]
            if not re.fullmatch(r'[a-f0-9]{32}', e['job']) or not re.fullmatch(r'[a-z0-9-]+\.png', e['file']):
                raise ValueError(f'{kind}/{facing}: invalid image source or job ID')
            jobs.add(e['job'])
            if e['file'] not in cache:
                path = source_dir / e['file']; ensure_source(path, e['job'], fetch)
                cache[e['file']] = extract_cels(path)
            cels = cache[e['file']][e['row']]
            ratio = e.get('widthRatio', 1)
            if not .8 <= ratio <= 1.25:
                raise ValueError(f'{kind}/{facing}: invalid width calibration')
            seen = set()
            for col, (im, foot) in enumerate(cels):
                anchor = e.get('anchors', [None] * a['columns'])[col] or foot
                head = e.get('headY', [None] * a['columns'])[col]
                try:
                    tile = render(im, anchor, head_landmark(im, anchor) if head is None else head, ratio, manifest)
                except ValueError as error:
                    raise ValueError(f'{kind}/{facing}/{col}: {error}') from error
                signature = tile.tobytes()
                if signature in seen:
                    raise ValueError(f'{kind}/{facing}/{col}: repeated pose')
                seen.add(signature)
                atlas.paste(tile, (col * a['w'], row * a['h']))
        ally = atlas.quantize(colors=256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE)
        for team, sheet in [('ally', ally), ('enemy', color_transfer(kind, ally))]:
            key = f'{team}-{kind}'; file = f'{key}.png'
            atlases[file] = sheet
            entries[key] = {'file': file, 'jobs': sorted(jobs)}
    for file, image in atlases.items():
        image.save(DEST / file, optimize=True)
    manifest['troops'] = entries
    (DEST / 'manifest.json').write_text(json.dumps(manifest, indent=2) + '\n', encoding='utf8')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('review', type=Path)
    parser.add_argument('source_dir', type=Path)
    parser.add_argument('--fetch', action='store_true', help='Download only existing jobs, never generate')
    args = parser.parse_args()
    if args.fetch:
        args.source_dir.mkdir(parents=True, exist_ok=True)
    pack(json.loads(args.review.read_text(encoding='utf-8-sig')), args.source_dir, args.fetch)
