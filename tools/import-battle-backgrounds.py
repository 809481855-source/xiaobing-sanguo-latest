"""Import the five supplied 720x1600 backgrounds as pixel-exact, optimized PNGs."""
import argparse
from io import BytesIO
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1] / 'assets' / 'battle'
# Source numbering: beach, dry camp, dunes, meadow, and the default pine pass.
FILES = ('backgrounds/coast.png', 'backgrounds/camp.png', 'backgrounds/dunes.png',
         'backgrounds/meadow.png', 'backgrounds/trail.png')


def import_backgrounds(folder, check_only=False):
    total_before = total_after = 0
    outputs = []
    for number, name in enumerate(FILES, 1):
        source = folder / f'\u80cc\u666f{number}.png'
        raw = source.read_bytes()
        with Image.open(BytesIO(raw)) as image:
            if image.size != (720, 1600) or image.format != 'PNG' or image.is_animated:
                raise ValueError(f'Expected one 720x1600 PNG: {source}')
            rgba = image.convert('RGBA')
            encoded = BytesIO()
            # If a future replacement has a color profile or transfer curve, keep the source container.
            if not any(key in image.info for key in ('icc_profile', 'gamma', 'chromaticity', 'srgb', 'exif')):
                # Fully opaque art needs only RGB. Keep alpha for any future translucent source.
                pixels = rgba.convert('RGB') if rgba.getchannel('A').getextrema() == (255, 255) else rgba
                pixels.save(encoded, format='PNG', optimize=True)
            target = ROOT / name
            data = target.read_bytes() if check_only else encoded.getvalue()
            if not check_only and (not data or len(data) > len(raw)):
                data = raw
            with Image.open(BytesIO(data)) as check:
                if check.size != rgba.size or check.convert('RGBA').tobytes() != rgba.tobytes():
                    raise ValueError(f'Pixel mismatch: {source}')
        outputs.append((target, data))
        print(f'{name}: {len(raw):,} -> {len(data):,} bytes')
        total_before += len(raw)
        total_after += len(data)
    if not check_only:
        for target, data in outputs:
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(data)
    print(f'PNG total: {total_before:,} -> {total_after:,} bytes (verified RGBA)')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder', type=Path)
    parser.add_argument('--check', action='store_true', help='compare installed PNGs with the supplied originals')
    args = parser.parse_args()
    import_backgrounds(args.folder, args.check)
