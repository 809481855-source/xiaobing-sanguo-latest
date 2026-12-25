"""Export legacy Guan Yu PSD groups into an isolated review directory."""
import argparse
import json
from pathlib import Path

from PIL import Image
from psd_tools import PSDImage

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / 'assets'
SIZE = (256, 256)
FOOT = (128, 248)
# X offsets on each body layer, measured between the soles (at the visible sole in profile).
POSES = {
    'north': ('背正', 77),
    'north-east': ('背右上', 66),
    'east': ('正右', 98),
    'south-east': ('正右下', 102),
    'south': ('正面', 88),
    'south-west': ('正左下', 95),
    'west': ('正左', 98),
    'north-west': ('背左上', 71),
}


def only_layer(parent, name):
    layers = [layer for layer in parent if layer.name == name]
    if len(layers) != 1:
        raise ValueError(f'Expected one layer named {name!r}, found {len(layers)}')
    return layers[0]


def export(source, out):
    out = out.resolve()
    if out.is_relative_to(ASSETS.resolve()):
        raise ValueError('Legacy PSD is a different design; export outside the runtime asset tree')
    psd = PSDImage.open(source)
    frames = {}
    out.mkdir(parents=True, exist_ok=True)
    for direction, (name, foot_x) in POSES.items():
        group = only_layer(psd, name)
        body = only_layer(group, '武将_关羽')
        image = group.composite(force=True).convert('RGBA')
        x = FOOT[0] - (body.left - group.left + foot_x)
        y = FOOT[1] - (body.bottom - group.top)
        if x < 0 or y < 0 or x + image.width > SIZE[0] or y + image.height > SIZE[1]:
            raise ValueError(f'Pose {name!r} exceeds the aligned canvas')
        frame = Image.new('RGBA', SIZE)
        frame.paste(image, (x, y))
        top = frame.getchannel('A').getbbox()[1]
        frame.save(out / f'{direction}.png', optimize=True)
        frames[f'hero-guan-yu-{direction}'] = dict(
            file=f'hero-directions/guan-yu/{direction}.png', x=0, y=0, w=SIZE[0], h=SIZE[1],
            footX=FOOT[0], footY=FOOT[1], topY=top,
        )
    # The 200-pixel supplied body renders at the old standing body's ~125-pixel size.
    (out / 'manifest.json').write_text(json.dumps(dict(renderScale=.625, frames=frames), indent=2) + '\n', encoding='utf-8')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path, help='Path to the supplied Guan Yu PSD')
    parser.add_argument('--out', type=Path, required=True, help='Isolated reference output outside assets/')
    args = parser.parse_args()
    export(args.source, args.out)
