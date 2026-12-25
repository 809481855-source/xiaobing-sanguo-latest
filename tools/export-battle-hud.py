"""Export HUD layers and a numeric font atlas from the updated battle PSD."""
import argparse
import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont
from psd_tools import PSDImage

ROOT = Path(__file__).resolve().parents[1] / 'assets' / 'battle'
CHARS = '0123456789/'
RESOLUTION = 3
TILE_W, TILE_H = 28, 38
PAD_X, BASELINE = 4, 30


def find(parent, name):
    matches = [layer for layer in parent if layer.name == name]
    if len(matches) != 1:
        raise ValueError(f'Expected one PSD layer {name!r}, got {len(matches)}')
    return matches[0]


def rect(layer):
    x, y, right, bottom = layer.bbox
    return {'x': x, 'y': y, 'w': right - x, 'h': bottom - y}


def text_style(layer):
    settings = layer.engine_dict['StyleRun']['RunArray'][0]['StyleSheet']['StyleSheetData']
    stroke = next(effect for effect in layer.effects if type(effect).__name__ == 'Stroke')
    return (round(float(settings['FontSize']) * layer.transform[0]),
            tuple(round(float(channel) * 255) for channel in settings['FillColor']['Values'][1:]),
            round(float(stroke.descriptor[b'Sz  '])))


def export(source, font, out):
    psd = PSDImage.open(source)
    if psd.size != (720, 1600):
        raise ValueError(f'Unexpected source canvas: {psd.size}')
    out.mkdir(parents=True, exist_ok=True)
    sprites = {}

    def save(layer, key):
        file = f'{key}.png'
        layer.composite(viewport=layer.bbox, force=True).convert('RGBA').save(out / file, optimize=True)
        sprites[key] = {'file': file, **rect(layer)}

    save(find(psd, '暂停按钮'), 'pause-button')

    for side, names in {
        'ally': ('我方战车血条', '我方战车血条底', '我方战车血条'),
        'enemy': ('对方战车血条', '敌方方战车血条底', '敌方战车血条'),
    }.items():
        group = find(psd, names[0])
        save(find(group, names[1]), f'cart-hp-{side}-base')
        save(find(group, names[2]), f'cart-hp-{side}-fill')

    enemy = next(g for g in psd if g.name == '敌方小兵血条' and any(l.name == '小兵扣血白条' for l in g))
    ally = next(g for g in psd if g.name == '我方血条')
    save(find(enemy, '小兵血条底'), 'troop-hp-base')
    save(find(enemy, '小兵扣血白条'), 'troop-hp-loss')
    save(next(layer for layer in enemy if layer.name.startswith('敌方小兵血条')), 'troop-hp-enemy')
    save(find(ally, '我方小兵血条'), 'troop-hp-ally')

    slots = {}
    for side, label in [('ally', '我方英雄站位'), ('enemy', '对方英雄站位')]:
        layers = sorted((l for l in find(psd, label) if l.name == '英雄坑位'), key=lambda l: l.left)
        if len(layers) != 5:
            raise ValueError(f'Expected five hero slots on {side}')
        if side == 'ally':
            save(layers[0], 'hero-slot')
        slots[side] = [rect(layer) for layer in layers]
    if any((slot['w'], slot['h']) != (sprites['hero-slot']['w'], sprites['hero-slot']['h'])
           for team in slots.values() for slot in team):
        raise ValueError('The hero-slot raster must fit every PSD slot without stretching')

    normal, critical = [], []
    for group in find(psd, '伤害数字'):
        text = next(layer for layer in group if layer.kind == 'type')
        icon = next((layer for layer in group if layer.name == '暴击伤害图标'), None)
        (critical if icon else normal).append((text_style(text), icon))
    normal.sort(key=lambda row: row[0][0])
    critical.sort(key=lambda row: row[0][0])
    if len(normal) != 3 or len(critical) != 3:
        raise ValueError('Expected three ordinary and three critical damage sizes in the PSD')
    for index, (_, icon) in enumerate(critical, 1):
        save(icon, f'critical-icon-{index}')

    # Separate outline and fill rows preserve the outline when neighboring glyphs overlap.
    styles = [style for style, _ in normal + critical] + [text_style(find(psd, '100/100'))]
    atlas = Image.new('RGBA', (len(CHARS) * TILE_W * RESOLUTION, 2 * len(styles) * TILE_H * RESOLUTION))
    draw = ImageDraw.Draw(atlas)
    rows = []
    for i, (size, color, stroke) in enumerate(styles):
        face = ImageFont.truetype(str(font), size * RESOLUTION)
        rows.append({'size': size, 'capHeight': -face.getbbox('0', anchor='ls')[1] / RESOLUTION,
                     'advance': [round(face.getlength(c) / RESOLUTION, 3) for c in CHARS]})
        for j, char in enumerate(CHARS):
            x = (TILE_W * j + PAD_X) * RESOLUTION
            y = (TILE_H * i * 2 + BASELINE) * RESOLUTION
            draw.text((x, y), char, fill=(0, 0, 0, 255), font=face, anchor='ls', stroke_width=stroke * RESOLUTION)
            draw.text((x, y + TILE_H * RESOLUTION), char, fill=(*color, 255), font=face, anchor='ls')
    atlas.save(out / 'battle-digits.png', optimize=True)
    sprites['battle-digits'] = {'file': 'battle-digits.png', 'x': 0, 'y': 0, 'w': atlas.width, 'h': atlas.height}
    data = {'sprites': sprites, 'slots': slots, 'digits': {
        'chars': CHARS, 'resolution': RESOLUTION, 'tileW': TILE_W, 'tileH': TILE_H,
        'padX': PAD_X, 'baseline': BASELINE, 'rows': rows,
    }}
    (out / 'manifest.json').write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('psd', type=Path)
    parser.add_argument('--font', type=Path, required=True, help='AlibabaPuHuiTi-3-105-Heavy.otf used by the PSD')
    parser.add_argument('--out', type=Path, default=ROOT / 'hud')
    args = parser.parse_args()
    export(args.psd, args.font, args.out)
