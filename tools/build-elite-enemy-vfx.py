"""Bake the approved VFX Studio glint/tint onto existing motion and directional poses.

Run: py -3.12 tools/build-elite-enemy-vfx.py [--studio-sheet output/elite-enemy-vfx/sheet.png]
The optional source refresh requires the original approved sheet. No pose is redrawn.
"""
import argparse
import hashlib
import json
from pathlib import Path

from PIL import Image, ImageOps

BATTLE = Path(__file__).resolve().parents[1] / 'assets' / 'battle'
DEST = BATTLE / 'elite-enemy'
ATLAS = json.loads((BATTLE / 'troop-attacks/manifest.json').read_text(encoding='utf-8'))['atlas']
LANCZOS = Image.Resampling.LANCZOS
STUDIO_SHA = 'B5CCA27533EBCFF74A5F9E83C635F95F829D99F25950663A428DD70673F05FFF'.lower()
FRONT_EYES = {
    'guard': ((38, 44), (57, 45)),
    'lancer': ((46, 51), (65, 52)),
    'cavalry': ((48, 43), (65, 44)),
    'archer': ((54, 43), (73, 43)),
}
# Cell-local pupil anchors, measured on existing attack art. Rows below are E, SE, S, SW, W.
# N/NE/NW have no visible pupils. Occluded eyes (e.g. behind the cavalry lance) are omitted.
DIRECTIONAL_EYES = {
    'guard': (
        (((108,76),), ((106,73),), ((110,77),), ((106,77),)),
        (((113,76),), ((113,75),), ((116,80),), ((101,80),)),
        (((81,78),(98,78)), ((89,77),(106,77)), ((85,79),(101,80)), ((76,80),(93,81))),
        (((73,79),(87,81)), ((74,78),(88,81)), ((83,79),(97,81)), ((90,80),(104,82))),
        (((77,77),), ((75,76),), ((72,79),), ((80,79),)),
    ),
    'lancer': (
        (((105,76),), ((110,73),), ((112,72),), ((110,74),)),
        (((94,77),(107,73)), ((102,77),(114,72)), ((109,79),(121,75)), ((105,77),(117,73))),
        (((89,79),(105,79)), ((87,79),(103,79)), ((79,81),(96,82)), ((85,78),(102,78))),
        (((80,78),(94,80)), ((75,77),(90,80)), ((74,80),(90,82)), ((72,77),(87,80))),
        (((78,75),), ((75,76),), ((67,75),), ((76,74),)),
    ),
    'cavalry': (
        (((105,70),), ((105,67),), ((105,65),), ((106,69),)),
        (((90,70),), ((89,68),(97,66)), ((89,69),(98,68)), ((89,68),)),
        (((88,73),(99,73)), ((86,75),(97,75)), ((85,76),(96,76)), ((88,73),(99,73))),
        (((86,73),(96,74)), ((86,73),(96,74)), ((91,76),(101,77)), ((86,71),(96,72))),
        (((89,74),), ((89,72),), ((88,71),), ((86,73),)),
    ),
    'archer': (
        (((102,74),), ((108,74),), ((106,74),), ((108,74),)),
        (((90,79),(102,77)), ((102,78),(112,76)), ((95,79),(106,76)), ((100,78),(110,76))),
        (((79,80),(95,80)), ((80,80),(96,80)), ((81,80),(96,80)), ((78,80),(94,80))),
        (((72,79),(86,81)), ((74,80),(88,81)), ((75,79),(89,81)), ((71,77),(85,80))),
        (((78,78),), ((78,77),), ((79,76),), ((78,77),)),
    ),
}


def refresh_studio_crops(path):
    assert hashlib.sha256(path.read_bytes()).hexdigest() == STUDIO_SHA, 'not the approved native-alpha Studio sheet'
    studio = Image.open(path)
    assert studio.mode == 'RGBA' and studio.size == (1024, 1024)
    # Original row 3 only: 4 loop cells at 128px, keeping their registered cell/pivot.
    aura = Image.new('RGBA', (512, 128))
    for i in range(4):
        frame = studio.crop((i * 256, 512, (i + 1) * 256, 768))
        aura.paste(frame.resize((128, 128), LANCZOS), (i * 128, 0))
    aura.save(DEST / 'aura.png', optimize=True)
    eye = studio.crop((0, 768, 256, 1024))
    box = eye.getchannel('A').point(lambda a: 255 if a >= 18 else 0).getbbox()
    eye.crop(box).save(DEST / 'source-eye.png', optimize=True)


def grade(cell, points, eye):
    alpha = cell.getchannel('A')
    red = ImageOps.colorize(ImageOps.grayscale(cell), '#25090f', '#ffc4a8', mid='#d82738', midpoint=147)
    result = Image.blend(cell.convert('RGB'), red, .86).convert('RGBA')
    result.putalpha(alpha)
    for x, y in points:
        result.alpha_composite(eye, (round(x - eye.width / 2), round(y - eye.height / 2)))
    # Don't widen the soldier footprint when eyes are close to a profile edge.
    result.putalpha(alpha)
    return result


def bake(path, w, h, anchors, eye):
    source = Image.open(path).convert('RGBA')
    expected = (len(anchors[0]) * w, len(anchors) * h)
    assert source.size == expected
    result = Image.new('RGBA', source.size)
    for row, frames in enumerate(anchors):
        for col, points in enumerate(frames):
            x, y = col * w, row * h
            cell = source.crop((x, y, x + w, y + h))
            result.paste(grade(cell, points, eye), (x, y))
    assert result.getchannel('A').tobytes() == source.getchannel('A').tobytes()
    result.save(DEST / f'{path.parent.name.removeprefix("troop-")}-{path.name.removeprefix("enemy-")}', optimize=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--studio-sheet', type=Path)
    args = parser.parse_args()
    DEST.mkdir(exist_ok=True)
    if args.studio_sheet:
        refresh_studio_crops(args.studio_sheet)
    glint = Image.open(DEST / 'source-eye.png').convert('RGBA')
    eye = glint.resize((14, round(14 * glint.height / glint.width)), LANCZOS)
    eye.putalpha(eye.getchannel('A').point(lambda a: round(a * .97)))
    for kind, front in FRONT_EYES.items():
        file = f'enemy-{kind}.png'
        with Image.open(BATTLE / file) as source:
            w, h = source.size
        bake(BATTLE / 'troop-motion' / file, w, h, [[front] * 9], eye)
        blind = ((), (), (), ())
        bake(BATTLE / 'troop-attacks' / file, ATLAS['w'], ATLAS['h'],
             [blind, blind, *DIRECTIONAL_EYES[kind], blind], eye)


if __name__ == '__main__':
    main()
