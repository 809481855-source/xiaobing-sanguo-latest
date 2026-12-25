"""Pack visually approved VFX Studio cels into shared battle atlases.

Usage: py -3.12 tools/pack-hero-attacks.py <review.json> [--require-all]
Needs Pillow, NumPy and SciPy. Review JSON is described in docs/directional-actors.md.
"""
import argparse
import json
from pathlib import Path
import re
from urllib.request import urlopen

import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = Path(__file__).resolve().parents[1]
DEST = ROOT / 'assets/battle/hero-attacks'
DIRECTIONS = ('north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west')
METRICS = json.loads((ROOT / 'assets/battle/hero-metrics.json').read_text(encoding='utf8'))
BODY_HEIGHT = METRICS['bodyHeight'] / METRICS['atlasScale']
HEROES = {key.removeprefix('hero-') for key in METRICS['portraitHeadY']}
CELL = (METRICS['atlas']['w'], METRICS['atlas']['h'])
ANCHOR = (METRICS['atlas']['footX'], METRICS['atlas']['footY'])
COLUMNS = METRICS['atlas']['columns']


def head_landmark(im, foot):
    """Find the first broad opaque part of the head above the planted feet.

    Measure a continuous run near the body's center, not the tip of a weapon,
    a thin ornament, or the bounding box of a slash trail. Source sheets with
    heavily occluded heads can override this landmark in the review file.
    """
    ax, ay = foot
    alpha = np.asarray(im)[:, :, 3]
    x0, x1 = max(0, round(ax-ay*.29)), min(im.width, round(ax+ay*.29))
    mask = alpha[:round(ay*.46), x0:x1] >= 215
    wide = []
    for row in mask:
        edges = np.flatnonzero(np.diff(np.r_[False, row, False]))
        wide.append(any((hi-lo) >= ay*.26 and abs(x0+(hi+lo)*.5-ax) <= ay*.18
                        for lo, hi in zip(edges[::2], edges[1::2])))
    for y in range(len(wide) - 4):
        if all(wide[y:y+5]):
            return y
    raise ValueError('Cannot find a reliable head landmark; supply headY in the review file')


def extract_cels(file, source_rows=4, *, source_columns=COLUMNS):
    if type(source_rows) is not int or source_rows not in (1, 4):
        raise ValueError('sourceRows must be 1 (a single direction) or 4 (the default sheet)')
    if type(source_columns) is not int or (source_columns != COLUMNS and (source_rows, source_columns) != (1, 1)):
        raise ValueError('Expected four columns or a single isolated cel')
    with Image.open(file) as source:
        rgba = np.asarray(source.convert('RGBA')).copy()
    alpha = rgba[:, :, 3]
    if (alpha < 16).mean() < .1:
        raise ValueError(f'{file}: expected an already keyed sheet with real alpha')
    labels, _ = ndimage.label(alpha > 48, structure=np.ones((3, 3)))
    sizes = np.bincount(labels.ravel())
    h, w = alpha.shape
    ids = [i for i in range(1, len(sizes)) if sizes[i] > h * w * .002]
    expected = source_rows * source_columns
    if len(ids) != expected:
        raise ValueError(f'{file}: expected {expected} isolated silhouettes, found {len(ids)}')
    cells, spans = [], []
    for i in ids:
        ys, xs = np.nonzero(labels == i)
        x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
        spans.append((x0, x1))
        region = np.s_[max(0, y0-3):y1+3, max(0, x0-3):x1+3]
        cel = rgba[region].copy()
        m = ndimage.binary_dilation(labels[region] == i, iterations=2)
        cel[~m] = 0  # Remove detached dots without cutting native AA on the silhouette.
        y, x = np.nonzero((cel[:, :, 3] > 96) & (np.indices(cel.shape[:2])[0] >= cel.shape[0] * .89))
        foot = (float(np.median(x)), float(np.percentile(y, 98)) + 1)
        cells.append((float(xs.mean()), float(np.percentile(ys, 95)), (Image.fromarray(cel), foot)))
    if source_rows == 1 and source_columns == COLUMNS:
        spans.sort()
        if any(left[1] > right[0] for left, right in zip(spans, spans[1:])):
            raise ValueError(f'{file}: single direction must have 4 separate columns with no horizontal overlap')
    cells.sort(key=lambda cel: cel[1])
    rows = [sorted(cells[i:i+source_columns], key=lambda cel: cel[0]) for i in range(0, expected, source_columns)]
    return [[cel[2] for cel in row] for row in rows]


def render_tile(im, foot, head, *, scale_span=None):
    ax, ay = foot
    if not (0 <= ax < im.width and 0 <= head < ay <= im.height):
        raise ValueError('Head and foot landmarks must be within the cel')
    # Preserve the authored width-to-height ratio, depth foreshortening and
    # foot registration. Long weapons must fit without compressing either axis.
    # A bent pose can have a shorter measured head-to-foot height without
    # being drawn at a different source scale. Preserve the lean when reviewed.
    span = ay - head if scale_span is None else scale_span
    if not np.isfinite(span) or not 0 < span <= im.height:
        raise ValueError('Scale reference span must be positive and within the source height')
    scale = BODY_HEIGHT / span
    cel = im.resize(tuple(round(length * scale) for length in im.size), Image.Resampling.LANCZOS)
    x, y = round(ANCHOR[0] - ax * scale), round(ANCHOR[1] - ay * scale)
    crop = cel.getchannel('A').getbbox()
    if not crop or x+crop[0] < 2 or y+crop[1] < 2 or x+crop[2] > CELL[0]-2 or y+crop[3] > CELL[1]-2:
        raise ValueError(f'Normalized cel exceeds canvas at {(x, y, cel.width, cel.height)}; check landmarks or add padding')
    tile = Image.new('RGBA', CELL)
    tile.alpha_composite(cel, (x, y))
    return tile


def validate_poses(tiles):
    for a, b in zip(tiles, tiles[1:]):
        # Test silhouette change relative to ink, not the fixed empty canvas.
        alpha_a = np.asarray(a.getchannel('A'), dtype=np.int16)
        alpha_b = np.asarray(b.getchannel('A'), dtype=np.int16)
        delta = np.abs(alpha_a - alpha_b).sum() / np.maximum(alpha_a, alpha_b).sum()
        if delta < .025:
            raise ValueError('Repeated pose: two adjacent cels have almost no silhouette change')


def normalize(cels, anchors=None, heads=None, scale_spans=None):
    anchors = [None] * len(cels) if anchors is None else anchors
    heads = [None] * len(cels) if heads is None else heads
    scale_spans = [None] * len(cels) if scale_spans is None else scale_spans
    if len(anchors) != len(cels) or len(heads) != len(cels) or len(scale_spans) != len(cels):
        raise ValueError('Expected optional foot/head landmarks and a scale span per cel')
    result = []
    for (im, foot), anchor, head, span in zip(cels, anchors, heads, scale_spans):
        foot = anchor or foot
        head = head_landmark(im, foot) if head is None else head
        result.append(render_tile(im, foot, head, scale_span=span))
    validate_poses(result)
    return result


def local_png(base, leaf):
    if not isinstance(leaf, str) or not re.fullmatch(r'[a-z0-9-]+\.png', leaf):
        raise ValueError('Expected a local PNG filename')
    return base / leaf


def review_source(base, entry, fetch):
    job = entry['job']
    if not re.fullmatch(r'[a-f0-9]{32}', job):
        raise ValueError('Expected VFX Studio image job ID')
    path = local_png(base, entry['file'])
    if fetch and not path.is_file():
        with urlopen(f'http://127.0.0.1:8767/api/image/file/{job}', timeout=30) as response:
            source = response.read(16 * 1024 * 1024 + 1)
        if len(source) > 16 * 1024 * 1024 or not source.startswith(b'\x89PNG\r\n\x1a\n'):
            raise ValueError('Expected a VFX Studio PNG under 16 MiB')
        path.write_bytes(source)
    return path


def reviewed_pose_tile(base, review, fetch):
    """Render one separately approved action cel without changing foot registration."""
    return isolated_pose_tile(review_source(base, review, fetch), review)


def isolated_pose_tile(path, review):
    (sprite, measured_foot), = extract_cels(path, 1, source_columns=1)[0]
    foot = review.get('foot') or measured_foot
    head = review.get('headY')
    if head is None:
        head = head_landmark(sprite, foot)
    return render_tile(sprite, foot, head, scale_span=review.get('scaleSpan'))


def match_pose_palette(cel, anchors):
    """Match reviewed RGB swatches while keeping every alpha pixel unchanged."""
    if not isinstance(anchors, dict) or not anchors or any(
        not isinstance(color, str) or not re.fullmatch(r'[0-9A-F]{6}', color)
        for pair in anchors.items() for color in pair
    ):
        raise ValueError('paletteAnchors must map six-digit uppercase RGB swatches to RGB swatches')
    source = np.array([list(bytes.fromhex(x)) for x in anchors], dtype=np.float64)
    target = np.array([list(bytes.fromhex(x)) for x in anchors.values()], dtype=np.float64)
    rgba = np.array(cel.convert('RGBA'))
    ink = rgba[:, :, 3] > 0
    pixels, index = np.unique(rgba[ink, :3], axis=0, return_inverse=True)
    distance_sq = ((pixels[:, None, :] - source[None, :, :]) ** 2).sum(axis=2)
    if not np.all((distance_sq == 0).any(axis=0)):
        missing = [key for key, seen in zip(anchors, (distance_sq == 0).any(axis=0)) if not seen]
        raise ValueError(f'Action source swatches changed: {", ".join(missing)}; recheck palette anchors')
    weights = 1 / (1 + distance_sq) ** 2
    distance = np.sqrt(distance_sq.min(axis=1))
    # Preserve transitions and antialiased colors near a reviewed material.
    # Unrelated colors, far from any anchor, are left untouched.
    strength = np.clip((52 - distance) / 27, 0, 1)
    corrected = pixels + (weights @ (target - source) / weights.sum(axis=1, keepdims=True)) * strength[:, None]
    exact, chosen = np.where(distance_sq == 0)
    corrected[exact] = target[chosen]
    rgba[ink, :3] = np.round(np.clip(corrected, 0, 255)).astype(np.uint8)[index]
    return Image.fromarray(rgba)


def pack(index, base, require_all, fetch, *, guan_idle_root=None, output=DEST):
    battle = guan_idle_root or ROOT / 'assets/battle'
    guan_idle = None
    guan_metrics = METRICS
    if 'guan-yu' in index:
        guan_idle = json.loads((battle / 'hero-directions/guan-yu/manifest.json').read_bytes())['frames']
        if guan_idle_root is not None:
            guan_metrics = json.loads((battle / 'hero-metrics.json').read_bytes())
    if not index or set(index) - HEROES:
        raise ValueError('Expected at least one known hero and no unknown heroes')
    if require_all and set(index) != HEROES:
        raise ValueError(f'Missing heroes: {HEROES - index.keys()}')
    manifest, images = {}, {}
    for hero, directions in index.items():
        if not directions or set(directions) - set(DIRECTIONS):
            raise ValueError(f'{hero}: missing or invalid directions')
        if require_all and set(directions) != set(DIRECTIONS):
            raise ValueError(f'{hero}: missing {set(DIRECTIONS) - directions.keys()}')
        atlas = Image.new('RGBA', (CELL[0] * COLUMNS, CELL[1] * len(DIRECTIONS)))
        sources, cache, pose_overrides, pose_palettes, strip_overrides = {}, {}, {}, {}, {}
        for row, facing in enumerate(DIRECTIONS):
            if facing not in directions:
                continue
            entry = directions[facing]
            try:
                path = review_source(base, entry, fetch)
            except ValueError as error:
                raise ValueError(f'{hero}/{facing}: {error}') from error
            job = entry['job']
            source_rows = entry.get('sourceRows', 4)
            if type(source_rows) is not int or source_rows not in (1, 4):
                raise ValueError(f'{hero}/{facing}: sourceRows must be 1 or 4')
            frames = entry.get('frames', [[entry.get('row', 0), col] for col in range(COLUMNS)])
            if (not isinstance(frames, list) or len(frames) != COLUMNS or any(
                not isinstance(coord, list) or len(coord) != 2 or any(type(i) is not int for i in coord)
                or not (0 <= coord[0] < source_rows and 0 <= coord[1] < COLUMNS) for coord in frames
            ) or len(set(map(tuple, frames))) != COLUMNS):
                raise ValueError(f'{hero}/{facing}: need four distinct valid source coordinates')
            key = (path, source_rows)
            if key not in cache:
                cache[key] = extract_cels(path, source_rows)
            cels = [cache[key][y][x] for y, x in frames]
            try:
                tiles = normalize(cels, entry.get('anchors'), entry.get('headY'))
                spans = entry.get('scaleSpans')
                strip_ready = entry.get('readyFromStrip', False)
                if type(strip_ready) is not bool or (strip_ready and hero != 'guan-yu'):
                    raise ValueError('readyFromStrip can override Guan Yu directional idle only')
                if spans is not None or strip_ready:
                    poised = normalize(cels, entry.get('anchors'), entry.get('headY'), spans)
                    selected = [span is not None for span in spans] if spans is not None else [False] * COLUMNS
                    if hero == 'guan-yu':
                        if selected[0] and not strip_ready:
                            raise ValueError('Keep the original Guan Yu ready cel at its calibrated size')
                        selected[0] = strip_ready
                if hero == 'guan-yu':
                    # Preserve the authored directional idle silhouette, but register it
                    # in the same atlas so turning never swaps draw geometry.
                    key = f'hero-guan-yu-{facing}'
                    idle = guan_idle[key]
                    with Image.open(battle / idle['file']) as im:
                        tiles[0] = render_tile(im.convert('RGBA'), (idle['footX'], idle['footY']),
                                               guan_metrics['guanYuHeadY'][key])
                row_offsets = [(col * CELL[0], row * CELL[1]) for col in range(COLUMNS)]
                if spans is not None or strip_ready:
                    for col, replace in enumerate(selected):
                        if replace:
                            pose_overrides[row_offsets[col]] = poised[col]
                patches = entry.get('poseOverrides', {})
                phases = {'windup': 1, 'release': 2, 'recovery': 3}
                if not isinstance(patches, dict) or set(patches) - phases.keys():
                    raise ValueError('poseOverrides accepts only windup, release and recovery')
                if (windup := entry.get('windupOverride')) is not None:
                    if 'windup' in patches:
                        raise ValueError('Windup cannot have two pose overrides')
                    patches = {**patches, 'windup': windup}
                if (strip := entry.get('stripOverride')) is not None:
                    # Keep the original row in the hero-wide quantization input so
                    # a redraw never changes the palette of unrelated directions.
                    strip_path = review_source(base, strip, fetch)
                    redraw = normalize(extract_cels(strip_path, 1)[0], strip.get('anchors'),
                                       strip.get('headY'), strip.get('scaleSpans'))
                    for phase, patch in patches.items():
                        if 'paletteAnchors' in patch:
                            raise ValueError('Use the strip palette for a strip override')
                        redraw[phases[phase]] = reviewed_pose_tile(base, patch, fetch)
                    ready_tile = None
                    if (ready := strip.get('readySource')) is not None:
                        ready_path = local_png(base, ready['file'])
                        ready_tile = isolated_pose_tile(ready_path, ready)
                        redraw[0] = ready_tile
                    validate_poses(redraw)
                    row_image = Image.new('RGBA', (CELL[0] * COLUMNS, CELL[1]))
                    for pos, tile in zip(row_offsets, redraw):
                        pose_overrides.pop(pos, None)
                        row_image.paste(tile, (pos[0], 0))
                    strip_overrides[(0, row * CELL[1])] = row_image, strip.get('paletteAnchors'), ready_tile
                    job = strip['job']
                else:
                    for phase, patch in patches.items():
                        pos = row_offsets[phases[phase]]
                        pose_overrides[pos] = reviewed_pose_tile(base, patch, fetch)
                        if 'paletteAnchors' in patch:
                            pose_palettes[pos] = patch['paletteAnchors']
                    if spans is not None or strip_ready or patches:
                        validate_poses([pose_overrides.get(pos, tile) for pos, tile in zip(row_offsets, tiles)])
            except ValueError as error:
                raise ValueError(f'{hero}/{facing}: {error}') from error
            for col, tile in enumerate(tiles):
                atlas.paste(tile, (col * CELL[0], row * CELL[1]))
            sources[facing] = job
        images[hero] = atlas, pose_overrides, pose_palettes, strip_overrides
        manifest[f'hero-{hero}'] = dict(file=f'{hero}.png', directions=sources)
    output.mkdir(parents=True, exist_ok=True)
    for hero, (atlas, overrides, palettes, strips) in images.items():
        atlas = atlas.quantize(colors=256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE)
        if overrides or strips:
            # Replace only reviewed cels after palette encoding: unchanged poses,
            # including the original hero recruitment/ready portrait, stay pixel-exact.
            atlas = atlas.convert('RGBA')
            for pos, cel in overrides.items():
                cel = cel.quantize(colors=256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE)
                if pos in palettes:
                    cel = match_pose_palette(cel, palettes[pos])
                atlas.paste(cel.convert('RGBA'), pos)
            for pos, (strip, anchors, ready_tile) in strips.items():
                strip = strip.quantize(colors=256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE)
                if anchors is not None:
                    strip = match_pose_palette(strip, anchors)
                atlas.paste(strip.convert('RGBA'), pos)
                if ready_tile is not None:
                    # Keep the user's prepared ready art and its colors, not the
                    # generated first cel or the rest of the strip's color grade.
                    atlas.paste(ready_tile, pos)
        atlas.save(output / f'{hero}.png', optimize=True)
    (output / 'manifest.json').write_text(json.dumps(dict(heroes=manifest), indent=2) + '\n', encoding='utf8')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('review', type=Path)
    parser.add_argument('--require-all', action='store_true')
    parser.add_argument('--source-dir', type=Path, help='Directory for original studio exports')
    parser.add_argument('--output', type=Path, default=DEST, help='Isolated output directory for trial packs')
    parser.add_argument('--fetch', action='store_true', help='Download existing job results only; never generate')
    args = parser.parse_args()
    base = args.source_dir or args.review.parent
    if args.fetch:
        base.mkdir(parents=True, exist_ok=True)
    pack(json.loads(args.review.read_text(encoding='utf-8-sig')), base, args.require_all, args.fetch, output=args.output)
