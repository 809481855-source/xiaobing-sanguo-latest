"""Build eight-frame walk/ride strips from the original troop cuts (no new art required)."""
from collections import deque
from math import pi, sin
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1] / 'assets' / 'battle'
OUT = ROOT / 'troop-motion'
WALK_FRAMES = 8
# Shadow starts, ankle seam, and independently animated boot/hoof columns in PSD pixels.
RIGS = {
    'guard': (84, 85, [(30, 53, 1), (54, 75, -1)]),
    'lancer': (89, 90, [(38, 59, 1), (63, 82, -1)]),
    'archer': (82, 83, [(36, 57, 1), (62, 82, -1)]),
    'cavalry': (98, 99, [(30, 45, 1), (46, 62, -1), (63, 80, -1), (80, 97, 1)]),
}


def remove_shadow(image, top):
    """Flood the baked ground shade from outside, preserving colored boots and outlines."""
    pixels = image.load()
    w, h = image.size
    base = pixels[w // 2, h - 4][:3]
    queue = deque([(x, h - 1) for x in range(w)])
    queue.extend((x, y) for y in range(top, h) for x in (0, w - 1))
    seen = set()
    while queue:
        x, y = queue.popleft()
        if (x, y) in seen or not (0 <= x < w and top <= y < h):
            continue
        seen.add((x, y))
        r, g, b, alpha = pixels[x, y]
        if alpha and max(abs(c - t) for c, t in zip((r, g, b), base)) > 24:
            continue
        pixels[x, y] = (0, 0, 0, 0)
        queue.extend(((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)))
    # The original shadow has a few disconnected anti-aliased flecks.
    remaining = {(x, y) for y in range(h) for x in range(w) if pixels[x, y][3]}
    largest = set()
    while remaining:
        start = remaining.pop()
        queue = deque([start])
        component = {start}
        while queue:
            x, y = queue.popleft()
            for neighbor in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)):
                if neighbor in remaining:
                    remaining.remove(neighbor)
                    component.add(neighbor)
                    queue.append(neighbor)
        if len(component) > len(largest):
            largest = component
    for y in range(top, h):
        for x in range(w):
            if (x, y) not in largest:
                pixels[x, y] = (0, 0, 0, 0)
    return image


def strip(team, troop):
    shadow, seam, feet = RIGS[troop]
    source = ROOT / f'{team}-{troop}.png'
    base = remove_shadow(Image.open(source).convert('RGBA'), shadow)
    w, h = base.size
    sheet = Image.new('RGBA', (w * (1 + WALK_FRAMES), h))
    sheet.paste(base, (0, 0))
    for index in range(WALK_FRAMES):
        step = sin(index * 2 * pi / WALK_FRAMES)
        frame = base.copy()
        for left, right, sign in feet:
            # Keep each ankle anchored while the exposed foot extends or lifts.
            lift = round(step * sign * (7 if troop == 'cavalry' else 6))
            band = base.crop((left, seam, right, h))
            band = band.resize((right - left, h - seam + lift), Image.Resampling.BILINEAR)
            frame.paste((0, 0, 0, 0), (left, seam, right, h))
            frame.paste(band, (left, seam), None)
        sheet.paste(frame, (w * (index + 1), 0))
    sheet.save(OUT / source.name, optimize=True)


if __name__ == '__main__':
    OUT.mkdir(exist_ok=True)
    for side in ('ally', 'enemy'):
        for kind in RIGS:
            strip(side, kind)
