"""Export the battle-start banner from the supplied PSD, keeping original pixels and bounds."""
import argparse
import json
from pathlib import Path
from psd_tools import PSDImage

ROOT = Path(__file__).resolve().parents[1] / 'assets' / 'battle' / 'hud'


def layer_with_id(parent, layer_id):
    return next(layer for layer in parent if layer.layer_id == layer_id)


def export(source, out):
    psd = PSDImage.open(source)
    if psd.size != (720, 1600):
        raise ValueError(f'Unexpected source canvas: {psd.size}')
    group = layer_with_id(psd, 853)  # 组件_开始战斗
    out.mkdir(parents=True, exist_ok=True)
    sprites = {}
    for key, layer_id in [('base', 850), ('icon', 851), ('title', 852)]:
        layer = layer_with_id(group, layer_id)
        name = f'battle-start-{key}'
        file = name + '.png'
        x, y, right, bottom = layer.bbox
        layer.composite(viewport=layer.bbox, force=True).convert('RGBA').save(out / file, optimize=True)
        sprites[name] = {'file': file, 'x': x, 'y': y, 'w': right - x, 'h': bottom - y}
    # The PSD mask is a nine-slice black overlay; a fill at the same opacity avoids a full-screen texture.
    shade = layer_with_id(group, 849)
    result = {'shadeOpacity': shade.opacity / 255, 'sprites': sprites}
    (out / 'battle-start.json').write_text(json.dumps(result, indent=2) + '\n', encoding='utf-8')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('psd', type=Path)
    parser.add_argument('--out', type=Path, default=ROOT)
    args = parser.parse_args()
    export(args.psd, args.out)
