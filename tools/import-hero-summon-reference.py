"""Isolate the light from the supplied gold GIF and bake a jade version for battle.

Requirements: Python 3, Pillow, NumPy. The original GIF is an authoring input only.
Run: py -3.12 tools/import-hero-summon-reference.py path/to/reference.gif
"""
import argparse
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageSequence

HUD = Path(__file__).resolve().parents[1] / 'assets' / 'battle' / 'hud'
SPEC = json.loads((HUD / 'manifest.json').read_text(encoding='utf-8'))['sprites']['hero-summon-fx']
# Start at the dark frame preceding ignition, not the bright frame where the GIF happens to wrap.
IGNITION_FRAME = 16
# The formed bottom rim in the reference runs roughly x=90..314 and y=323..382.
SOURCE_ANCHOR = (202, 352.5)
SOURCE_RIM = (224, 59)
SHAFT_Y_SCALE = 2.5
SUPERSAMPLE = 2


def extract(gif):
    with Image.open(gif) as source:
        duration = []
        frames = []
        for frame in ImageSequence.Iterator(source):
            duration.append(frame.info.get('duration'))
            frames.append(np.asarray(frame.convert('RGB'), dtype=np.float32))
        if source.size != (400, 500) or duration != [SPEC['frameMs']] * SPEC['frames']:
            raise ValueError('Expected the reviewed 400x500, 40-frame summon reference at 30 ms per frame')
    stack = np.stack(frames)
    # Repeated static backdrop (including its marks) cancels in the temporal difference.
    # The floor removes small amounts of gold spill even in the darkest GIF frames.
    # Recover light energy across the bright horizon without copying the backdrop seam.
    floor = stack.min(axis=0)
    delta = (stack - floor).clip(0)
    r, g, b = np.moveaxis(delta, -1, 0)
    warm = np.minimum(r - .76 * b, g - .70 * b)
    dark_signal = (.71 * r + .26 * g + .03 * b - 3).clip(0) * ((warm - 2) / 9).clip(0, 1)
    backdrop = floor[..., 0]
    bright_confidence = ((backdrop - 43) / 72).clip(0, 1)
    headroom = (235 / np.maximum(90, 255 - backdrop)).clip(1, 2.6)
    bright_signal = (.89 * r * headroom - 3).clip(0) * ((r - 2) / 10).clip(0, 1)
    signal = dark_signal * (1 - bright_confidence) + bright_signal * bright_confidence
    # Gentle attenuation only below the ground plane, never cutting the hoop or its expanding rim.
    y = np.arange(source.height)
    spill = 1 - .70 * ((y - 390) / 57).clip(0, 1)
    return signal * spill[None, :, None]


def tint(light):
    # Recolor the original energy, without rebuilding any shafts/ribbons/particles or changing their timing.
    strength = (light / 212).clip(0, 1)
    opacity = np.where(light > 0, .98 * strength ** .94, 0)
    values = [0, .16, .42, .73, 1]
    colors = [(8, 126, 66), (10, 180, 85), (39, 224, 108), (103, 252, 151), (224, 255, 206)]
    rgba = np.empty((*light.shape, 4), dtype=np.uint8)
    for i, stops in enumerate(zip(*colors)):
        rgba[..., i] = np.interp(strength, values, stops).round().astype(np.uint8)
    rgba[..., 3] = (opacity * 255).round().astype(np.uint8)
    return Image.fromarray(rgba, 'RGBA')


def projection_mesh():
    """Remap the standing rim to the pad axes; don't stretch the full pillar vertically."""
    w, h = SPEC['cellW'], SPEC['cellH']
    x_scale = SOURCE_RIM[0] / SPEC['groundW']
    y_scale = SOURCE_RIM[1] / SPEC['groundH']
    left = SOURCE_ANCHOR[0] - SPEC['pivotX'] * x_scale
    right = left + w * x_scale

    def source_y(row):
        dy = row / SUPERSAMPLE - SPEC['pivotY']
        # Keep the larger dissipating wave in the ground plane too. Ease back to the
        # reference's vertical scale in the upper shafts and down in the reflection.
        start, end = (34, 83) if dy < 0 else (42, 59)
        p = min(1., max(0., (abs(dy) - start) / (end - start)))
        scale = y_scale + (SHAFT_Y_SCALE - y_scale) * (p * p * (3 - 2 * p))
        return SOURCE_ANCHOR[1] + dy * scale

    mesh = []
    for row in range(h * SUPERSAMPLE):
        top, bottom = source_y(row), source_y(row + 1)
        mesh.append(((0, row, w * SUPERSAMPLE, row + 1),
                     (left, top, left, bottom, right, bottom, right, top)))
    return mesh


def bake(light):
    w, h, cols = SPEC['cellW'], SPEC['cellH'], SPEC['columns']
    mesh = projection_mesh()
    sheet = Image.new('RGBA', (SPEC['w'], SPEC['h']))
    for f in range(SPEC['frames']):
        index = (IGNITION_FRAME + f) % SPEC['frames']
        rgba = tint(light[index]).transform((w * SUPERSAMPLE, h * SUPERSAMPLE), Image.Transform.MESH, mesh,
                                           resample=Image.Resampling.BICUBIC)
        rgba = rgba.resize((w, h), Image.Resampling.LANCZOS)
        alpha = rgba.getchannel('A')
        rgba = Image.composite(rgba, Image.new('RGBA', rgba.size), alpha.point(lambda a: 255 if a > 2 else 0))
        sheet.paste(rgba, ((f % cols) * w, (f // cols) * h))
    return sheet


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('reference', type=Path)
    parser.add_argument('--output', type=Path, default=HUD / SPEC['file'])
    args = parser.parse_args()
    bake(extract(args.reference)).save(args.output, optimize=True)
