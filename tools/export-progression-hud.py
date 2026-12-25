"""Export authored buttons, cards and progress UI from the challenge PSD, without redrawing them."""
import argparse
import json
from pathlib import Path

from psd_tools import PSDImage

def find(parent, name):
    matches = [layer for layer in parent if layer.name == name]
    if len(matches) != 1:
        raise ValueError(f'Expected one PSD layer {name!r}, got {len(matches)}')
    return matches[0]

OUT = Path(__file__).resolve().parents[1] / 'assets' / 'battle' / 'hud'


def export(source, out):
    psd = PSDImage.open(source)
    if psd.size != (720, 1600):
        raise ValueError(f'Unexpected source canvas: {psd.size}')
    manifest_path = out / 'manifest.json'
    manifest = json.loads(manifest_path.read_text(encoding='utf-8'))
    sprites = manifest['sprites']

    def save(key, layer, bounds=None, layer_filter=None, trim_right=False):
        bounds = bounds or layer.bbox
        image = layer.composite(viewport=bounds, force=True, layer_filter=layer_filter).convert('RGBA')
        if not image.getbbox():
            raise ValueError(f'Empty PSD export: {key}')
        if trim_right:
            image = image.crop((0, 0, image.getbbox()[2], image.height))
        file = f'{key}.png'
        image.save(out / file, optimize=True)
        sprites[key] = dict(file=file, x=bounds[0], y=bounds[1], w=image.width, h=image.height)

    buttons = find(psd, '按钮')
    for key, color, title, coin_x in [
        ('upgrade-lord-button', '绿', '升级', 40),
        ('refresh-heroes-button', '黄', '刷新', 545),
    ]:
        face = find(buttons, f'战斗{color}色按钮')
        layers = [face, find(buttons, f'战斗{color}色按钮货币底'), find(buttons, title),
                  next(l for l in buttons if l.name == '金币' and l.left == coin_x)]
        save(key, buttons, face.bbox, lambda l: l is buttons or any(l is child for child in layers))

    save('challenge-wave', find(find(psd, '第几关'), '第几关底'))
    progress = find(psd, '关卡进度')
    for key, name in [('challenge-progress-base', '关卡进度底'), ('challenge-progress-fill', '关卡进度'),
                      ('challenge-progress-marker', '关卡进度标尺图标')]:
        save(key, find(progress, name), trim_right=key == 'challenge-progress-fill')

    cards = find(psd, '刷新卡牌')
    first = min((l for l in cards if l.name == '卡牌'), key=lambda l: l.left)
    save('progression-card-green', find(first, '英雄卡牌_绿'))
    for key, color in [('blue', '蓝'), ('purple', '紫'), ('orange', '橙')]:
        save(f'progression-card-{key}', find(cards, f'英雄卡牌_{color}'))
    save('progression-card-recommended', find(cards, '推荐'))
    save('progression-card-upgrade', find(cards, '卡牌升级图标'))
    save('progression-card-prompt', find(cards, '选一个英雄'))
    save('progression-card-shade', find(cards, '图层 5'))
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('psd', type=Path)
    parser.add_argument('--out', type=Path, default=OUT)
    args = parser.parse_args()
    export(args.psd, args.out)
