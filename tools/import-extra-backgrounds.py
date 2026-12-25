"""Import five user-supplied battlefield images as pixel-exact lossless WebP.

Usage: py -3 tools/import-extra-backgrounds.py --source-dir <original folder> [--check]
"""
import argparse
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'assets/battle/backgrounds'
SOURCES = {
    'chibi': 'fd5a7cce7f514260a8cdf9fb2d65006c.png',
    'night': '174d78cbcb10468dbab9a90acdf6e610.png',
    'weicamp': '548f683d63674d05b62c14a2458602a7.png',
    'riverside': 'a8a40ec39c08459fbd2641775e9a29da.png',
    'winter': 'f33fb3b3906947b28148ee2d653ef6c6.png',
}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source-dir', type=Path, required=True)
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    records = {}
    OUT.mkdir(parents=True, exist_ok=True)
    for name, file in SOURCES.items():
        source = args.source_dir / file
        raw = source.read_bytes()
        with Image.open(BytesIO(raw)) as decoded:
            original = decoded.convert('RGBA')
            icc = decoded.info.get('icc_profile')
            if not icc and any(k in decoded.info for k in ('gamma', 'chromaticity')):
                raise ValueError(f'Cannot preserve this color profile in WebP: {file}')
        output = BytesIO()
        original.save(output, 'WEBP', lossless=True, method=6, exact=True, **({'icc_profile': icc} if icc else {}))
        data = output.getvalue()
        with Image.open(BytesIO(data)) as decoded:
            result = decoded.convert('RGBA')
            if result.size != original.size or result.tobytes() != original.tobytes():
                raise ValueError(f'Lossless pixel check failed: {file}')
            if decoded.info.get('icc_profile') != icc:
                raise ValueError(f'Color profile mismatch: {file}')
        if len(data) >= len(raw):
            raise ValueError(f'Lossless WebP is not smaller than the original: {file}')
        target = OUT / f'{name}.webp'
        if args.check:
            if target.read_bytes() != data:
                raise ValueError(f'Imported image differs from its source: {target}')
        else:
            target.write_bytes(data)
        records[name] = {'source': file, 'sourceSha256': sha256(raw).hexdigest(),
                         'outputSha256': sha256(data).hexdigest(), 'width': original.width,
                         'height': original.height, 'sourceBytes': len(raw), 'outputBytes': len(data)}
        print(f'{name}: {original.width}x{original.height}, {len(raw):,} -> {len(data):,} bytes')
    manifest = json.dumps(records, indent=2, ensure_ascii=False) + '\n'
    path = OUT / 'extra-backgrounds.json'
    if args.check:
        if path.read_text(encoding='utf-8') != manifest:
            raise ValueError('Extra background provenance manifest differs')
    else:
        path.write_text(manifest, encoding='utf-8')


if __name__ == '__main__':
    main()
