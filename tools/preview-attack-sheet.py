"""Make a small, opaque JPEG for chat-based sprite review. Never use it as art input."""

import argparse
from io import BytesIO
from pathlib import Path

from PIL import Image, ImageColor

MAX_EDGE = 704
MAX_BYTES = 96 * 1024


def preview(source, crop=None, background='#252b33'):
    with Image.open(source) as original:
        if crop is not None:
            x0, y0, x1, y1 = crop
            if not (0 <= x0 < x1 <= original.width and 0 <= y0 < y1 <= original.height):
                raise ValueError('Crop must be a non-empty rectangle inside the original image')
        sprite = (original.crop(crop) if crop is not None else original).convert('RGBA')
    sprite.thumbnail((MAX_EDGE, MAX_EDGE), Image.Resampling.LANCZOS)
    flattened = Image.new('RGB', sprite.size, ImageColor.getrgb(background))
    flattened.paste(sprite, mask=sprite.getchannel('A'))
    while True:
        for quality in (85, 75, 65, 55):
            buffer = BytesIO()
            flattened.save(buffer, 'JPEG', quality=quality, optimize=True)
            if buffer.tell() <= MAX_BYTES:
                return buffer.getvalue()
        flattened.thumbnail((max(1, flattened.width * 3 // 4), max(1, flattened.height * 3 // 4)),
                            Image.Resampling.LANCZOS)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('output', type=Path, help='A separate .jpg/.jpeg preview')
    parser.add_argument('--crop', type=int, nargs=4, metavar=('LEFT', 'TOP', 'RIGHT', 'BOTTOM'))
    parser.add_argument('--background', default='#252b33', help='Background color (default: charcoal)')
    args = parser.parse_args()
    if args.output.suffix.lower() not in {'.jpg', '.jpeg'} or args.source.resolve() == args.output.resolve():
        parser.error('Use a separate .jpg/.jpeg output file')
    if args.output.exists() and args.output.samefile(args.source):
        parser.error('Output must not alias the original image')
    try:
        data = preview(args.source, args.crop, args.background)
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_bytes(data)
    except (ValueError, OSError) as exc:
        parser.error(str(exc))
    print(f'{len(data):,} bytes: {args.output}')


if __name__ == '__main__':
    main()
