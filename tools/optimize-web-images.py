"""Build smaller lossless variants for all runtime PNGs and verify RGBA pixels."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
import re
import subprocess

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'web' / 'optimized'
MANIFEST = OUT / 'manifest.json'


def runtime_images():
    paths = subprocess.check_output(['node', '--input-type=module', '-e', """
        import { RUNTIME_RESOURCES } from './src/resources.ts';
        console.log(JSON.stringify(RUNTIME_RESOURCES.filter(r => r.mime === 'image/png').map(r => r.path)));
    """], cwd=ROOT, encoding='utf-8')
    return sorted(json.loads(paths))


def pixels(raw):
    with Image.open(BytesIO(raw)) as image:
        return image.convert('RGBA')


def verify(original, encoded, source):
    decoded = pixels(encoded)
    if original.size != decoded.size or original.tobytes() != decoded.tobytes():
        raise ValueError(f'Pixel mismatch: {source}')


def optimize(source):
    raw = (ROOT / source).read_bytes()
    original = pixels(raw)
    encoded = BytesIO()
    # Preserve transparent RGB as well as alpha. Don't discard source color profiles.
    with Image.open(BytesIO(raw)) as image:
        color_profile = image.info.get('icc_profile')
        # The WebP container cannot carry PNG gamma/chromaticity chunks.
        if not color_profile and any(key in image.info for key in ('gamma', 'chromaticity')):
            return source, None, len(raw), len(raw)
        options = {'icc_profile': color_profile} if color_profile else {}
    original.save(encoded, format='WEBP', lossless=True, method=6, exact=True, **options)
    data = encoded.getvalue()
    if len(data) >= len(raw):
        return source, None, len(raw), len(raw)
    verify(original, data, source)
    name = f'{Path(source).stem}-{sha256(data).hexdigest()[:16]}.webp'
    (OUT / name).write_bytes(data)
    return source, {'file': name, 'sha256': sha256(raw).hexdigest()}, len(raw), len(data)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true', help='verify shipped variants without re-encoding')
    parser.add_argument('--only', nargs='+', metavar='PATH', help='update specific runtime PNGs, leaving other variants intact')
    args = parser.parse_args()
    paths = runtime_images()
    if args.only and (args.check or not set(args.only) <= set(paths)):
        parser.error('--only accepts runtime PNG paths and cannot be combined with --check')
    if args.check:
        manifest = json.loads(MANIFEST.read_text(encoding='utf-8'))
        for path, entry in manifest.items():
            raw = (ROOT / path).read_bytes()
            optimized = (OUT / entry['file']).read_bytes()
            if path not in paths or sha256(raw).hexdigest() != entry['sha256'] or len(optimized) >= len(raw):
                raise ValueError(f'Stale or oversized variant: {path}')
            verify(pixels(raw), optimized, path)
        print(f'Pixel-exact variants verified: {len(manifest)}')
        return
    OUT.mkdir(parents=True, exist_ok=True)
    previous = json.loads(MANIFEST.read_text(encoding='utf-8')) if MANIFEST.exists() else {}
    with ThreadPoolExecutor(max_workers=4) as pool:
        results = list(pool.map(optimize, sorted(set(args.only)) if args.only else paths))
    manifest = {path: entry for path, entry in previous.items() if path in paths} if args.only else {}
    for source, variant, _, _ in results:
        if variant:
            manifest[source] = variant
        else:
            manifest.pop(source, None)
    manifest = dict(sorted(manifest.items()))
    MANIFEST.write_text(json.dumps(manifest, indent=2) + '\n', encoding='utf-8')
    # Only remove previously generated files directly under the output directory.
    live = {item['file'] for item in manifest.values()}
    for entry in previous.values():
        file = entry['file']
        if file not in live and re.fullmatch(r'[a-z0-9-]+\.webp', file):
            (OUT / file).unlink(missing_ok=True)
    old_bytes = sum(original for _, _, original, _ in results)
    new_bytes = sum(optimized for _, _, _, optimized in results)
    print(f'{sum(bool(variant) for _, variant, _, _ in results)}/{len(results)} PNGs optimized: {old_bytes:,} -> {new_bytes:,} bytes')


if __name__ == '__main__':
    main()
