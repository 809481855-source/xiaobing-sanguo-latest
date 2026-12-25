"""Export editable hero sheets and stage a lossless, frame-level reimport.

Nothing in `stage` writes to the runtime asset directories. It neither rescales
submitted pixels nor changes game art metadata or skill sockets automatically.
"""
import argparse
from hashlib import sha256
import json
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
BATTLE = ROOT / 'assets/battle'
MANIFEST = '图集交接清单.json'
DIRECTIONS = ('正后', '右后', '右侧', '右前', '正面', '左前', '左侧', '左后')
PHASES = ('准备', '蓄力', '出击', '收招')


def read_json(path):
    return json.loads(path.read_text(encoding='utf-8-sig'))


def write_json(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def spec(battle):
    metrics = read_json(battle / 'hero-metrics.json')
    bank = read_json(battle / 'hero-attacks/manifest.json')['heroes']
    names = {hero: Path(metrics['sourceBodyCalibration']['heroes'][hero]['referenceFile']).stem for hero in bank}
    if len(names) != 9 or len(set(names.values())) != len(names):
        raise ValueError('Expected nine unique hero names from the source-body metadata')
    w, h, x, y, cols = (metrics['atlas'][k] for k in ('w', 'h', 'footX', 'footY', 'columns'))
    if cols != len(PHASES) or {len(e['directions']) for e in bank.values()} != {len(DIRECTIONS)}:
        raise ValueError('Unexpected battle atlas geometry')
    return dict(cell=[w, h], foot=[x, y], directions=list(DIRECTIONS), phases=list(PHASES), heroes=names), bank


def atlas_path(folder):
    return folder / f'{folder.name}_八方向图集.png'


def frame_paths(folder):
    return [folder / '单帧' / f'{r+1:02}-{direction}' / f'{c+1:02}-{phase}.png'
            for r, direction in enumerate(DIRECTIONS) for c, phase in enumerate(PHASES)]


def sheet_size(cell):
    return cell[0] * len(PHASES), cell[1] * len(DIRECTIONS)


def offsets(cell):
    w, h = cell
    return [(c*w, r*h) for r in range(len(DIRECTIONS)) for c in range(len(PHASES))]


def split_sheet(sheet, cell):
    w, h = cell
    return [sheet.crop((x, y, x+w, y+h)) for x, y in offsets(cell)]


def image_png(path, expected_size):
    with Image.open(path) as im:
        if im.format != 'PNG' or im.size != expected_size or getattr(im, 'n_frames', 1) != 1:
            raise ValueError(f'{path}: 需要单张 {expected_size[0]}×{expected_size[1]} PNG，不能裁切画布或用 APNG')
        if not ('A' in im.getbands() or 'transparency' in im.info):
            raise ValueError(f'{path}: 缺少透明通道')
        return im.convert('RGBA')


def fingerprint(rgba):
    # Some art editors update RGB channels where alpha is zero. Those changes
    # are invisible and should not count as edits or stale-source conflicts.
    visible = Image.alpha_composite(Image.new('RGBA', rgba.size), rgba)
    return sha256(visible.tobytes()).hexdigest()


def ink_bounds(image, path):
    alpha = image.getchannel('A')
    bound = alpha.getbbox()
    if not bound or alpha.getextrema()[1] < 32:
        raise ValueError(f'{path}: 帧为空白')
    l, t, r, b = bound
    if min(l, t, image.width-r, image.height-b) < 2:
        raise ValueError(f'{path}: 人物或武器贴边；四周至少留 2 像素透明边，避免截断')
    return list(bound)


def require_new(path):
    if path.exists():
        raise ValueError(f'{path}: 请使用一个新的输出目录，不覆盖之前的交付或自检文件')


def make_guide(path, meta):
    cell, foot = meta['cell'], meta['foot']
    w, h = cell
    x0, y0 = foot
    im = Image.new('RGBA', sheet_size(cell), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    for x, y in offsets(cell):
        d.rectangle((x, y, x+w-1, y+h-1), outline='#24cdf0', width=1)
        d.line((x+2, y+y0, x+w-3, y+y0), fill='#38cba1')
        d.line((x+x0, y+y0-8, x+x0, y+y0+8), fill='#ef8750', width=2)
        d.line((x+x0-6, y+y0, x+x0+6, y+y0), fill='#ef8750', width=2)
    im.save(path, optimize=True)


def instructions(meta):
    dirs, phases = ' → '.join(DIRECTIONS), ' → '.join(PHASES)
    w, h = meta['cell']; x, y = meta['foot']; sw, sh = sheet_size(meta['cell'])
    return f'''小兵三国｜九位武将八方向图集 · 逐帧编辑包

推荐改法：打开「武将姓名 / 单帧 / 方向」下指定 PNG，用 Photoshop、Krita、Aseprite 等支持透明 PNG 的软件直接修改。保存时原位覆盖这张文件，不必同步改完整图集，也不用改其他 31 帧。
也可以直接改该武将的「武将姓名_八方向图集.png」。同一帧不要同时在两处做不同版本的修改：导入时会报冲突，不会猜哪份有效。

单帧固定 {w}×{h} 像素；完整图集固定 {sw}×{sh} 像素，4 列 × 8 行。
行（上到下）：{dirs}。
列（左到右）：{phases}。
脚点：单格内 ({x}, {y})，原点在格子左上角，像素坐标从 0 开始。

保留透明背景、文件名、格位和完整画布；别用「裁掉透明像素 / Trim」导出，不要转 JPG。头、身体和武器可以画在同一帧，但不要画入地面、导线、投影、独立技能特效或单轴压宽/拉高。人物及武器四周至少留 2 像素透明边。
附带的「脚点参考线_不要合并.png」可以作为临时参考图层，导出前隐藏或移除；青线是格框，绿线是脚线，橙十字是脚点。

改完把带「{MANIFEST}」的整个文件夹或 ZIP 交回即可。若只交改动的 PNG，请保留武将／方向／帧名，并告诉我对应此编辑包。系统会比较像素，检查冲突、裁切与错误尺寸，先生成审稿用的图集，再由我校对脚点、身高及技能离手点后接入，不会自动改正式游戏。
'''


def export_pack(output, battle=BATTLE):
    require_new(output)
    meta, bank = spec(battle)
    cell = tuple(meta['cell'])
    output.mkdir(parents=True)
    hashes = {}
    for hero, name in meta['heroes'].items():
        directory = output / name
        path = battle / 'hero-attacks' / bank[hero]['file']
        sheet = image_png(path, sheet_size(cell))
        hashes[hero] = []
        for frame, dest in zip(split_sheet(sheet, cell), frame_paths(directory)):
            ink_bounds(frame, dest)
            dest.parent.mkdir(parents=True, exist_ok=True)
            frame.save(dest, optimize=True)
            hashes[hero].append(fingerprint(frame))
        atlas_path(directory).write_bytes(path.read_bytes())
    write_json(output / MANIFEST, {'formatVersion': 1, **meta, 'baseFrames': hashes})
    make_guide(output / '脚点参考线_不要合并.png', meta)
    (output / '使用说明.txt').write_text(instructions(meta), encoding='utf-8-sig')
    return len(bank) * len(DIRECTIONS) * len(PHASES)


def stage_pack(source, output, battle=BATTLE):
    require_new(output)
    meta, bank = spec(battle)
    delivered = read_json(source / MANIFEST)
    if delivered.get('formatVersion') != 1 or any(delivered.get(k) != v for k, v in meta.items()):
        raise ValueError('编辑包格位或角色清单与当前版本不匹配')
    cell = tuple(meta['cell'])
    staged, changes = {}, []
    for hero, name in meta['heroes'].items():
        folder = source / name
        leaf = bank[hero]['file']
        live = image_png(battle / 'hero-attacks' / leaf, sheet_size(cell))
        current = split_sheet(live, cell)
        edited_sheet = split_sheet(image_png(atlas_path(folder), sheet_size(cell)), cell)
        base = delivered['baseFrames'][hero]
        if len(base) != len(current) or any(len(x) != 64 or not all(c in '0123456789abcdef' for c in x) for x in base):
            raise ValueError(f'{name}: 编辑包的基准帧指纹无效')
        next_keys = [fingerprint(im) for im in current]
        touched_rows = set()
        for i, (start, atlas_cel, path, offset) in enumerate(zip(base, edited_sheet, frame_paths(folder), offsets(cell))):
            frame = image_png(path, cell)
            a, b, c = fingerprint(frame), fingerprint(atlas_cel), next_keys[i]
            if a == b == start:
                continue
            if a != start and b != start and a != b:
                raise ValueError(f'{path}: 单帧与完整图集都改了，但像素不同')
            requested = b if a == start else a
            if requested == c:
                continue
            if c != start:
                raise ValueError(f'{path}: 游戏中的同一帧在交付后也已变化，需要重基或人工合并')
            pixels = atlas_cel if a == start else frame
            bounds = ink_bounds(pixels, path)
            live.paste(pixels, offset)
            next_keys[i] = requested
            row, col = divmod(i, len(PHASES))
            touched_rows.add(row)
            changes.append(dict(hero=hero, name=name, direction=DIRECTIONS[row], phase=PHASES[col],
                                cellIndex=i, oldBounds=list(current[i].getchannel('A').getbbox()), newBounds=bounds,
                                frontEyeReview=row == 4 and col == 0, visualSocketReview=col == 2))
        for row in touched_rows:
            start = row * len(PHASES)
            if len(set(next_keys[start:start+len(PHASES)])) != len(PHASES):
                raise ValueError(f'{name}/{DIRECTIONS[row]}: 修改后有完全重复的动作帧')
        if touched_rows:
            staged[leaf] = live
    output.mkdir(parents=True)
    if staged:
        (output / 'hero-attacks').mkdir()
    for leaf, sheet in staged.items():
        sheet.save(output / 'hero-attacks' / leaf, optimize=True)
    write_json(output / '修改报告.json', {'status': 'staged-not-installed', 'changes': changes})
    return changes


def zip_pack(folder, path):
    require_new(path)
    if path.resolve().is_relative_to(folder.resolve()):
        raise ValueError('ZIP output must be outside the export directory')
    with ZipFile(path, 'x', compression=ZIP_DEFLATED) as archive:
        for file in sorted(folder.rglob('*')):
            if file.is_file():
                archive.write(file, (Path(folder.name) / file.relative_to(folder)).as_posix())


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    sub = cli.add_subparsers(dest='action', required=True)
    out = sub.add_parser('export', help='export nine named per-frame editing folders')
    out.add_argument('output', type=Path)
    out.add_argument('--zip', type=Path)
    stage = sub.add_parser('stage', help='compare hand-edited assets and write a trial pack only')
    stage.add_argument('source', type=Path, help='unpacked edit folder containing the handoff manifest')
    stage.add_argument('output', type=Path)
    args = cli.parse_args()
    try:
        if args.action == 'export':
            if args.zip:
                require_new(args.zip)
            print(f'{export_pack(args.output)} editable frames exported')
            if args.zip:
                zip_pack(args.output, args.zip)
        else:
            print(f'{len(stage_pack(args.source, args.output))} changed frames staged; game unchanged')
    except (ValueError, OSError, KeyError) as err:
        cli.exit(1, f'{err}\n')


if __name__ == '__main__':
    main()
