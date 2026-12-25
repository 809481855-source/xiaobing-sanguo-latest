"""Report candidate walk-strip issues; numbers are clues, not visual approval.

Example: py -3.12 tools/audit-recruit-walk.py original.png strip.png --row 3
The source atlas uses 184x152 cells and the walk strip has exactly four cells.
"""
import argparse
import json
import statistics
from pathlib import Path
from PIL import Image

W, H = 184, 152

def inspect(frame):
    rgba = frame.convert('RGBA')
    pix = rgba.load()
    edge = max([pix[x, y][3] for x in range(W) for y in (0, H - 1)] +
               [pix[x, y][3] for y in range(H) for x in (0, W - 1)])
    green = [pix[x, y][:3] for y in range(min(90, H)) for x in range(W)
             if pix[x, y][3] > 245 and pix[x, y][1] > pix[x, y][0] * 1.15
             and pix[x, y][1] > pix[x, y][2] * 1.15]
    bbox = rgba.getchannel('A').point(lambda a: 255 if a > 10 else 0).getbbox()
    return {'bbox_alpha_gt_10': bbox, 'edge_alpha_max': edge,
            'green_sample_count': len(green),
            'green_rgb_median': [round(statistics.median(v[i] for v in green), 1) for i in range(3)] if green else None}

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('atlas', type=Path)
    parser.add_argument('walk', type=Path)
    parser.add_argument('--row', type=int, required=True, help='zero-based row in the attack atlas')
    args = parser.parse_args()
    atlas = Image.open(args.atlas).convert('RGBA')
    walk = Image.open(args.walk).convert('RGBA')
    if args.row < 0 or atlas.width < W or atlas.height < (args.row + 1) * H:
        parser.error('attack atlas does not contain the requested 184x152 row')
    if walk.size != (4 * W, H):
        parser.error('walk strip must contain exactly four 184x152 cells')
    source = atlas.crop((0, args.row * H, W, (args.row + 1) * H))
    frames = [walk.crop((i * W, 0, (i + 1) * W, H)) for i in range(4)]
    print(json.dumps({'warning': 'Color samples and alpha bounds are not visual or animation approval.',
                      'source': inspect(source), 'frames': [inspect(f) for f in frames],
                      'identical_frame_pairs': [[i + 1, j + 1] for i in range(4) for j in range(i + 1, 4)
                                                if frames[i].tobytes() == frames[j].tobytes()]},
                     ensure_ascii=False, indent=2))

if __name__ == '__main__':
    main()
