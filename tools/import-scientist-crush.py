"""Bake the approved V4 review cels into story-only PNG atlases.
Run: py -3.12 tools/import-scientist-crush.py output/scientist-black-hole-crush
The review sources and grading recipe are not runtime dependencies.
"""
import argparse
from importlib.util import module_from_spec, spec_from_file_location
import json
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
JOBS = {'image-result.json': '2c14f00a062742388a71ddd7f625f8eb',
        'tail-result.json': '8212527859824fb688c4512e2a640d2e',
        'burst-v4-result.json': '6bd9e2ac5c984d80a73c5b9e41fd4b95'}


def pack(output, name, images, cell, cols):
    atlas = Image.new('RGBA', (cols * cell, (len(images) + cols - 1) // cols * cell))
    for i, image in enumerate(images):
        tile = image.resize((cell, cell), Image.Resampling.LANCZOS)
        area = tile.getchannel('A').getbbox()
        if area and min(area[0], area[1], cell - area[2], cell - area[3]) < 3:
            raise ValueError(f'{name} frame {i}: transparent margin missing')
        atlas.paste(tile, ((i % cols) * cell, (i // cols) * cell))
    atlas.save(output / f'scientist-crush-{name}.png', optimize=True)


def build(directory, output):
    for filename, expected in JOBS.items():
        job = json.loads((directory / filename).read_text(encoding='utf-8-sig'))
        if job['imageJob'] != expected or not job['transparent']:
            raise ValueError(f'{filename}: expected the approved native-alpha Studio job')
    spec = spec_from_file_location('crush_review', directory / 'preview-v4.py')
    review = module_from_spec(spec)
    spec.loader.exec_module(review)
    v2 = review.V2
    v2.base.grade = review.V3.grade_reference
    v2.grade_wake = review.V3.grade_thread
    normal, wake, burst = v2.base.load_tiles(), v2.load_wake(), review.load_burst()
    # Seven smooth charge poses plus a separate muzzle star, then twelve aligned ball poses.
    charge = [v2.phase(normal, [0, 1, 2], i / 3) for i in range(7)] + [normal[0]]
    heads = [v2.head_only(normal[i]) for i in range(4, 8)]
    charge += [v2.phase(heads, [0, 1, 2, 3], i / 3, True) for i in range(12)]
    pack(output, 'cast', charge, 112, 5)
    # The first 24 samples continuously curl around the ball; last 8 bank the detached wisps/motes.
    tail = [v2.phase(wake, list(range(8)), i / 3, True) for i in range(24)] + wake[8:]
    pack(output, 'wake', tail, 112, 8)
    frames = []
    for frame in range(57):
        time = frame / 60
        i = max(i for i, at in enumerate(review.TIMES) if at <= time)
        j = min(i + 1, len(review.TIMES) - 1)
        p = 0 if j == i else float(review.soft(review.TIMES[i], review.TIMES[j], time))
        frames.append(v2.blend(burst[i], burst[j], p))
    pack(output, 'burst', frames, 144, 8)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('review', type=Path)
    parser.add_argument('--output', type=Path, default=ROOT / 'assets/story')
    args = parser.parse_args()
    build(args.review.resolve(), args.output.resolve())
