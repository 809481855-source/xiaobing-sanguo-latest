"""Pack reviewed battle cels into bounded runtime pages without changing a visible pixel."""
import argparse
from dataclasses import dataclass
from hashlib import sha256
import json
from pathlib import Path
import struct

from PIL import Image, PngImagePlugin

ROOT = Path(__file__).resolve().parents[1]
BATTLE = ROOT / 'assets/battle'
OUT = BATTLE / 'atlases'
MANIFEST = BATTLE / 'trimmed-atlases.json'
GUTTER = 2
PAGE_TARGET = 1024
PAGE_MAX = 2048


def manifest(path):
    return json.loads((BATTLE / path).read_text(encoding='utf-8'))


def groups():
    heroes = manifest('hero-attacks/manifest.json')['heroes']
    hero_cell = manifest('hero-metrics.json')['atlas']
    troops = manifest('troop-attacks/manifest.json')
    troop_cell = troops['atlas']
    hero_size = hero_cell['w'], hero_cell['h']
    troop_size = troop_cell['w'], troop_cell['h']
    # Keep a page usable even if only one of its heroes is recruited. No arbitrary mega page.
    yield 'hero-attacks', 2, [(f'hero-attacks/{entry["file"]}', hero_size) for _, entry in sorted(heroes.items())]
    for team in ('ally', 'enemy'):
        yield f'troop-attacks-{team}', 4, [(f'troop-attacks/{entry["file"]}', troop_size)
            for key, entry in sorted(troops['troops'].items()) if key.startswith(team + '-')]
    # Optional red variants stay separate from both normal teams. Keep the authored eyes and body colors.
    yield 'elite-attacks', 4, [(f'elite-enemy/attacks-{key.removeprefix("enemy-")}.png', troop_size)
        for key in sorted(troops['troops']) if key.startswith('enemy-')]
    def square(clip):
        return 'vfx/' + clip['file'], (clip['cell'], clip['cell'])

    skills = manifest('vfx/hero-skill-sequences.json')
    shared = [skills['particles'], *skills['lifecycle'].values(), manifest('vfx/hero-skill-enhanced.json')]
    yield 'skill-shared', 4, list(map(square, shared))
    yield 'skill-flight-loops', 1, [square(manifest('vfx/hero-skill-flight-loops.json'))]
    # The skill clips retain their own working sets and can be prefetched independently.
    for name, clip in sorted(skills['styles'].items()):
        yield f'skill-{name}', 1, [('vfx/' + clip['file'], (clip['width'], clip['height']))]
    for name, meta in [('cao-cao', 'cao-cao-vfx'), ('liu-bei', 'liu-bei-cross')]:
        yield f'skill-{name}', 2, list(map(square, manifest(f'vfx/{meta}.json').values()))


@dataclass
class Frame:
    index: int
    left: int
    top: int
    pixels: Image.Image


@dataclass
class Source:
    key: str
    cell: tuple[int, int]
    size: tuple[int, int]
    color: tuple
    digest: str
    frames: list[Frame]


def read_source(key, cell):
    original = BATTLE / key
    w, h = cell
    with Image.open(original) as image:
        # Separate pages if artwork uses different color spaces/transfer metadata.
        color = tuple(image.info.get(k) for k in ('icc_profile', 'srgb', 'gamma', 'chromaticity'))
        rgba = image.convert('RGBA')
    width, height = rgba.size
    if width % w or height % h:
        raise ValueError(f'{key}: {rgba.size} is not divided by {cell}')
    columns, rows = width // w, height // h
    frames = []
    for index in range(columns * rows):
        x, y = index % columns * w, index // columns * h
        cel = rgba.crop((x, y, x + w, y + h))
        box = cel.getchannel('A').getbbox()
        if box is None:
            continue
        l, t, r, b = box
        # Keep the original one-pixel silhouette fringe and all nonzero alpha, even very faint glows.
        l, t, r, b = max(0, l - 1), max(0, t - 1), min(w, r + 1), min(h, b + 1)
        pixels = cel.crop((l, t, r, b))
        # Restore on the authored cell to catch any lost visible pixel or offset.
        rebuilt = Image.new('RGBA', (w, h))
        rebuilt.paste(pixels, (l, t))
        if rebuilt.getchannel('A').tobytes() != cel.getchannel('A').tobytes():
            raise ValueError(f'Lost visible pixels: {key} cel {index}')
        frames.append(Frame(index, l, t, pixels))
    if not frames:
        raise ValueError(f'Empty atlas: {key}')
    return Source(key, cell, rgba.size, color, sha256(original.read_bytes()).hexdigest(), frames)


def align(n):
    return (n + 3) // 4 * 4


def placements(frames, limit, height_limit):
    rows, positions, height = [], {}, 0
    for key, index, frame in frames:
        w, h = frame.pixels.size
        pitch = w + GUTTER * 2
        row = next((r for r in rows if r[0] + pitch <= limit), None)
        if row is None:
            row = [0, height]
            rows.append(row)
            height += h + GUTTER * 2
            if height > height_limit:
                return None
        positions[key, index] = [row[0] + GUTTER, row[1] + GUTTER, w, h, frame.left, frame.top]
        row[0] += pitch
    return align(max(r[0] for r in rows)), align(height), positions


def pack(sources, limit):
    frames = sorted(((s.key, f.index, f) for s in sources for f in s.frames),
                    key=lambda o: (-o[2].pixels.height, -o[2].pixels.width, o[0], o[1]))
    minimum = align(max(f.pixels.width for _, _, f in frames) + GUTTER * 2)
    if minimum > limit:
        return None
    return min((p for width in [*range(minimum, limit, 8), limit]
                if (p := placements(frames, width, limit))),
               key=lambda p: (p[0] * p[1], max(p[:2]), p[0]), default=None)


def area(packed):
    return packed[0] * packed[1]


def pages(sources, max_sources):
    batches = []
    for source in sources:
        single = pack([source], PAGE_TARGET)
        if single is None:
            # Move a large hand-authored clip, not a merged group, to a bounded fallback page.
            large = pack([source], PAGE_MAX)
            if large is None:
                raise ValueError(f'{source.key}: cannot fit in {PAGE_MAX}px; split the authored clip')
            batches.append(([source], large, False))
            continue
        choices = []
        for i, (members, current, joinable) in enumerate(batches):
            if not joinable or len(members) == max_sources or members[0].color != source.color:
                continue
            candidate = pack([*members, source], PAGE_TARGET)
            # At most 3% extra decoded pixels in return for one fewer resource/texture.
            if candidate and area(candidate) * 100 <= (area(current) + area(single)) * 103:
                choices.append((area(candidate) - area(current), i, candidate))
        if choices:
            _, i, candidate = min(choices, key=lambda item: item[:2])
            batches[i] = ([*batches[i][0], source], candidate, True)
        else:
            batches.append(([source], single, True))
    return batches


def exact_palette(result):
    colors = result.getcolors(256)
    if colors is None:
        return result
    rgba = sorted(color for _, color in colors)
    index = {color: i for i, color in enumerate(rgba)}
    get_pixels = getattr(result, 'get_flattened_data', result.getdata)
    indexed = Image.frombytes('P', result.size, bytes(index[color] for color in get_pixels()))
    indexed.putpalette([channel for color in rgba for channel in color[:3]])
    indexed.info['transparency'] = bytes(color[3] for color in rgba)
    if indexed.convert('RGBA').tobytes() != result.tobytes():
        raise ValueError('Palette encoding lost pixels')
    return indexed


def write_page(path, result, color, check):
    if check:
        with Image.open(path) as disk:
            on_disk = tuple(disk.info.get(k) for k in ('icc_profile', 'srgb', 'gamma', 'chromaticity'))
            if on_disk != color or disk.size != result.size or disk.convert('RGBA').tobytes() != result.tobytes():
                raise ValueError(f'Stale packed pixels or color metadata: {path}')
        return
    profile, srgb, gamma, chromaticity = color
    info = PngImagePlugin.PngInfo()
    if srgb is not None:
        info.add(b'sRGB', struct.pack('>B', srgb))
    if gamma is not None:
        info.add(b'gAMA', struct.pack('>I', round(gamma * 100000)))
    if chromaticity is not None:
        info.add(b'cHRM', struct.pack('>8I', *(round(c * 100000) for c in chromaticity)))
    exact_palette(result).save(path, optimize=True, pnginfo=info, icc_profile=profile)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true', help='verify the shipped files without writing')
    args = parser.parse_args()
    specs = {}
    total_pixels = 0
    total_input = 0
    seen_pages = set()
    if not args.check:
        OUT.mkdir(exist_ok=True)
    for group, max_sources, entries in groups():
        sources = [read_source(key, size) for key, size in entries]
        group_pixels = group_input = 0
        for page_num, (members, (w, h, positions), _) in enumerate(pages(sources, max_sources), 1):
            file = f'{group}-{page_num:02}.png'
            path = OUT / file
            seen_pages.add(file)
            result = Image.new('RGBA', (w, h))
            for source in members:
                sw, sh = source.cell
                ow, oh = source.size
                group_input += ow * oh
                table = [None] * (ow // sw * (oh // sh))
                for frame in source.frames:
                    x, y, fw, fh, _, _ = pos = positions[source.key, frame.index]
                    result.paste(frame.pixels, (x, y))
                    table[frame.index] = pos
                if source.key in specs:
                    raise ValueError(f'Duplicate logical atlas: {source.key}')
                specs[source.key] = {'file': f'atlases/{file}', 'cell': source.cell, 'columns': ow // sw,
                                     'sourceHash': source.digest, 'frames': table}
            # Verify every rectangle after all neighbors are written, not just its own paste.
            for source in members:
                for frame in source.frames:
                    x, y, fw, fh, _, _ = positions[source.key, frame.index]
                    if result.crop((x, y, x + fw, y + fh)).tobytes() != frame.pixels.tobytes():
                        raise ValueError(f'Overlapping atlas cel: {source.key} {frame.index}')
            write_page(path, result, members[0].color, args.check)
            group_pixels += w * h
            print(f'{file:32} {w:4}x{h:<4} {len(members)} source(s)')
        total_pixels += group_pixels
        total_input += group_input
        if group_pixels >= group_input:
            raise ValueError(f'{group}: packing did not save decoded pixels')
    serialized = json.dumps(specs, separators=(',', ':'), ensure_ascii=True) + '\n'
    if args.check:
        if MANIFEST.read_text(encoding='utf-8') != serialized:
            raise ValueError(f'Stale layout: {MANIFEST}')
        if {p.name for p in OUT.glob('*.png')} != seen_pages:
            raise ValueError(f'Stale generated pages: {OUT}')
    else:
        previous = manifest(MANIFEST.name)
        for stale in {Path(spec['file']) for spec in previous.values()}:
            # Delete only obsolete generated files in our own atlas output directory.
            if stale.parent.as_posix() == 'atlases' and stale.name not in seen_pages and stale.suffix == '.png':
                (OUT / stale.name).unlink(missing_ok=True)
        MANIFEST.write_text(serialized, encoding='utf-8')
    print(f'{len(specs)} sources -> {len(seen_pages)} pages, RGBA-equivalent '
          f'{total_input * 4 / 1048576:.2f} -> {total_pixels * 4 / 1048576:.2f} MiB')


if __name__ == '__main__':
    main()
