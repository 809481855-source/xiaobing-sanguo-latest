"""Export runtime JPEG backgrounds without resizing or replacing the PNG artwork."""

import argparse
from io import BytesIO
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
SOURCES = ('assets/login/login-battlefield.png', 'assets/battle/backgrounds/trail.png',
           *(f'assets/battle/backgrounds/{name}.png' for name in ('camp', 'coast', 'dunes', 'meadow')))


def export(source):
    original = ROOT / source
    with Image.open(original) as image:
        if image.format != 'PNG' or image.is_animated:
            raise ValueError(f'Expected one PNG: {source}')
        # Some login artwork is slightly translucent along the edge. Use the login canvas color.
        rgba = image.convert('RGBA')
        if rgba.getchannel('A').getextrema() != (255, 255):
            if not source.startswith('assets/login/'):
                raise ValueError(f'Expected an opaque battle background: {source}')
            rgba = Image.alpha_composite(Image.new('RGBA', rgba.size, '#ca835a'), rgba)
        buffer = BytesIO()
        profile = {'icc_profile': image.info['icc_profile']} if 'icc_profile' in image.info else {}
        rgba.convert('RGB').save(buffer, format='JPEG', quality=90, optimize=True, **profile)
        encoded = buffer.getvalue()
        with Image.open(BytesIO(encoded)) as result:
            if result.format != 'JPEG' or result.size != image.size:
                raise ValueError(f'Invalid JPEG: {source}')
            result.load()
    if len(encoded) >= original.stat().st_size:
        raise ValueError(f'JPEG must be smaller than the original: {source}')
    original.with_suffix('.jpg').write_bytes(encoded)
    print(f'{source}: {original.stat().st_size:,} -> {len(encoded):,} bytes')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--include-login-draft', action='store_true', help='also export the optional login PSD draft PNG')
    args = parser.parse_args()
    for source in (*SOURCES, *(['assets/login/login-psd.png'] if args.include_login_draft else [])):
        export(source)
