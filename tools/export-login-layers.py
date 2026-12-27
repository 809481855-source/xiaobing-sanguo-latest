"""Export separate, lossless login artwork from the user's layered PSD.

Usage: py -3 tools/export-login-layers.py <login.psd>
The flattened PSD supplies the final button appearance (including Photoshop text
and layer effects), and each button layer supplies its real transparency.
"""
from pathlib import Path
import sys
from PIL import Image
from psd_tools import PSDImage

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'assets' / 'login'


def main(path: str) -> None:
    psd = PSDImage.open(path)
    if psd.size != (720, 1600) or len(psd) != 4:
        raise ValueError('Unexpected PSD canvas or layer count')
    background, start, _text, settings = psd
    if [layer.bbox for layer in (background, start, settings)] != [(-45, 0, 765, 1600), (168, 1213, 550, 1369), (62, 182, 118, 238)]:
        raise ValueError('Unexpected PSD layer positions')
    bg = background.composite().convert('RGBA').crop((45, 0, 765, 1600))
    flattened = psd.topil().convert('RGBA')
    OUT.mkdir(parents=True, exist_ok=True)
    bg.save(OUT / 'login-screen.png', 'PNG', optimize=True)
    # Keep the lossless master, and use a high-quality compact JPEG at runtime.
    # This keeps the WeChat package within its strict total-size limit.
    bg.convert('RGB').save(OUT / 'login-screen.jpg', 'JPEG', quality=90, optimize=True, progressive=True, subsampling=0)
    check = Image.open(OUT / 'login-screen.png').convert('RGBA')
    if check.tobytes() != bg.tobytes():
        raise ValueError('Background PNG did not preserve source pixels')
    for layer, name in [(start, 'login-start.png'), (settings, 'login-settings.png')]:
        x, y, right, bottom = layer.bbox
        alpha = layer.composite().convert('RGBA').getchannel('A')
        backdrop = bg.crop((x, y, right, bottom)).convert('RGB')
        final = flattened.crop((x, y, right, bottom)).convert('RGB')
        # Recover the button's original composite, including PSD type effects,
        # without baking its background into antialiased button edges.
        pixels = []
        for base, target, a in zip(backdrop.getdata(), final.getdata(), alpha.getdata()):
            rgb = tuple(max(0, min(255, round((target[i] * 255 - base[i] * (255 - a)) / a))) if a else 0
                        for i in range(3))
            pixels.append((*rgb, a))
        image = Image.new('RGBA', alpha.size)
        image.putdata(pixels)
        image.save(OUT / name, optimize=True)
        if Image.open(OUT / name).convert('RGBA').tobytes() != image.tobytes():
            raise ValueError(f'{name} PNG did not preserve pixels')
        preview = bg.crop((x, y, right, bottom))
        preview.alpha_composite(image)
        differences = [abs(a - b) for actual, target in zip(preview.convert('RGB').getdata(), final.getdata())
                       for a, b in zip(actual, target)]
        print(name, image.size, 'max reconstruction error', max(differences),
              'mean', round(sum(differences) / len(differences), 4))
    print('Background:', bg.size, 'button-free; PNG master and buttons lossless, runtime JPEG quality 90')


if __name__ == '__main__':
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    main(sys.argv[1])
