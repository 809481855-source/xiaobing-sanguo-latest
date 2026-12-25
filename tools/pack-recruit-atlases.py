"""Pack recruit attack and walk cels into character-local mobile pages, losslessly.

The authored sources remain untouched. --check reconstructs and verifies every page and
layout against them. Existing hero/VFX atlas files and manifests are never modified.
"""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import re
import runpy
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
BATTLE = ROOT / 'assets/battle'
OUT = BATTLE / 'recruit-atlases'
MANIFEST = BATTLE / 'recruit-atlases.json'
helper = runpy.run_path(str(ROOT / 'tools/pack-trimmed-atlases.py'))
read_source, pages, write_page = (helper[k] for k in ('read_source', 'pages', 'write_page'))


def groups():
    roster = json.loads((BATTLE / 'new-troops/manifest.json').read_text(encoding='utf-8'))['units']
    code = (ROOT / 'src/battle/new-recruits.ts').read_text(encoding='utf-8')
    block = code.split('export const NEW_RECRUIT_WALK_SOURCES = [', 1)[1].split('] as const;', 1)[0]
    entries = re.findall(r"\['((?:troop[1-5]|elite[12])[A-Za-z]+)', 'assets/battle/(new-troops/[^']+)'\]", block)
    if len(entries) != block.count("['") or len({key for key, _ in entries}) != len(entries):
        raise ValueError('Walk registry format changed, or contains duplicate entries')
    for kind, unit in roster.items():
        cell = tuple(unit['cell'])
        sources = [('new-troops/' + unit['file'], cell)]
        sources.extend((path, cell) for key, path in entries if key.startswith(kind) and key[len(kind):len(kind)+1].isupper())
        yield kind, sources


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    if not args.check:
        OUT.mkdir(exist_ok=True)
    specs = {}
    total_before = total_after = page_count = 0
    for kind, entries in groups():
        sources = [read_source(key, cell) for key, cell in entries]
        for page_num, (members, (w, h, positions), _) in enumerate(pages(sources, 4), 1):
            name = f'{kind}-{page_num:02}.png'
            result = Image.new('RGBA', (w, h))
            for source in members:
                sw, sh = source.cell
                ow, oh = source.size
                table = [None] * ((ow // sw) * (oh // sh))
                total_before += ow * oh
                for frame in source.frames:
                    x, y, fw, fh, _, _ = pos = positions[source.key, frame.index]
                    result.paste(frame.pixels, (x, y))
                    table[frame.index] = pos
                if source.key in specs:
                    raise ValueError('Duplicate source: ' + source.key)
                specs[source.key] = {'file': f'recruit-atlases/{name}', 'cell': source.cell,
                                     'columns': ow // sw, 'sourceHash': source.digest, 'frames': table}
            for source in members:
                for frame in source.frames:
                    x, y, fw, fh, _, _ = positions[source.key, frame.index]
                    if result.crop((x, y, x + fw, y + fh)).tobytes() != frame.pixels.tobytes():
                        raise ValueError(f'Overlapping or changed pixels: {source.key} frame {frame.index}')
            write_page(OUT / name, result, members[0].color, args.check)
            page_hash = sha256((OUT / name).read_bytes()).hexdigest()
            for source in members:
                specs[source.key]['pageHash'] = page_hash
            total_after += w*h
            page_count += 1
            print(f'{name:20} {w:4}x{h:<4} {len(members)} source(s)')
    encoded = json.dumps(specs, separators=(',', ':'), ensure_ascii=True) + '\n'
    if args.check:
        if MANIFEST.read_text(encoding='utf-8') != encoded:
            raise ValueError('Recruit atlas manifest is stale')
    else:
        MANIFEST.write_text(encoded, encoding='utf-8')
    if total_after >= total_before:
        raise ValueError('Packed recruit pages did not save decoded pixels')
    print(f'{len(specs)} sources -> {page_count} pages; decoded RGBA equivalent: '
          f'{total_before*4/1048576:.2f} -> {total_after*4/1048576:.2f} MiB')

if __name__ == '__main__':
    main()
