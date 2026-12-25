import json
from pathlib import Path
import runpy
import tempfile
import unittest
from zipfile import ZipFile

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
HANDOFF = runpy.run_path(str(ROOT / 'tools/hero-atlas-handoff.py'))


class HeroAtlasHandoffTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.battle = self.root / 'battle'
        self.pack = self.root / '逐帧编辑包'
        self.staged = self.root / 'stage'
        self.cell = (24, 20)
        directory = self.battle / 'hero-attacks'; directory.mkdir(parents=True)
        heroes, marks = {}, {}
        for i in range(9):
            hero, leaf = f'hero-{i}', f'{i}.png'
            self.name = f'武将{i}'
            heroes[hero] = dict(file=leaf, directions={str(j): '' for j in range(8)})
            marks[hero] = dict(referenceFile=f'{self.name}.png')
            sheet = Image.new('RGBA', (96, 160))
            for j, (x, y) in enumerate(HANDOFF['offsets'](self.cell)):
                ImageDraw.Draw(sheet).rectangle((x+6, y+4, x+17, y+15), fill=(i+20, j*7, 200, 255))
            sheet.save(directory / leaf)
        (directory/'manifest.json').write_text(json.dumps(dict(heroes=heroes)), encoding='utf8')
        (self.battle/'hero-metrics.json').write_text(json.dumps(dict(atlas=dict(w=24,h=20,footX=12,footY=16,columns=4),
            sourceBodyCalibration=dict(heroes=marks))), encoding='utf8')
        self.assertEqual(HANDOFF['export_pack'](self.pack, self.battle), 288)
        self.folder = self.pack / self.name
        self.paths = HANDOFF['frame_paths'](self.folder)

    def change(self, path, xy, rgb):
        with Image.open(path) as image:
            changed = image.convert('RGBA')
        changed.putpixel(xy, rgb)
        changed.save(path)

    def stage(self):
        return HANDOFF['stage_pack'](self.pack, self.staged, self.battle)

    def test_roundtrip_zip_and_no_changes(self):
        dest = self.root/'editable.zip'
        HANDOFF['zip_pack'](self.pack, dest)
        with ZipFile(dest) as archive:
            self.assertIsNone(archive.testzip())
            self.assertEqual(len(archive.namelist()), 300)
        self.change(self.paths[0], (0,0), (255, 255, 255, 0))
        self.assertEqual(self.stage(), [])
        self.assertFalse((self.staged/'hero-attacks').exists())

    def test_one_frame_and_one_atlas_edit_can_coexist(self):
        sheet_path = self.battle/'hero-attacks/8.png'
        before = sheet_path.read_bytes()
        self.change(self.paths[2], (9, 9), (9, 9, 9, 255))
        self.change(HANDOFF['atlas_path'](self.folder), (24+9, 20+9), (120, 27, 200, 255))
        changes = self.stage()
        self.assertEqual([item['cellIndex'] for item in changes], [2,5])
        self.assertTrue(changes[0]['visualSocketReview'])
        self.assertEqual(sheet_path.read_bytes(), before)
        with Image.open(self.staged/'hero-attacks/8.png') as updated:
            self.assertEqual(updated.getpixel((48+9,9)), (9,9,9,255))
            self.assertEqual(updated.getpixel((24+9,20+9)), (120,27,200,255))

    def test_overlapping_edits_are_not_implicitly_merged(self):
        self.change(self.paths[0], (9, 9), (9, 9, 9, 255))
        self.change(HANDOFF['atlas_path'](self.folder), (9, 9), (120, 27, 200, 255))
        with self.assertRaisesRegex(ValueError, '但像素不同'):
            self.stage()
        self.assertFalse(self.staged.exists())

    def test_stale_game_frame_cannot_be_overwritten(self):
        self.change(self.paths[0], (9, 9), (9, 9, 9, 255))
        self.change(self.battle/'hero-attacks/8.png', (9, 9), (120, 27, 200, 255))
        with self.assertRaisesRegex(ValueError, '在交付后也已变化'):
            self.stage()

    def test_wrong_size_and_edge_fail_without_writing(self):
        with Image.open(self.paths[0]) as original:
            seed = original.copy()
        seed.crop((1, 1, 23, 20)).save(self.paths[0])
        with self.assertRaisesRegex(ValueError, '不能裁切画布'):
            self.stage()
        seed.save(self.paths[0])
        self.change(self.paths[0], (0,9), (255, 255, 255, 255))
        with self.assertRaisesRegex(ValueError, '透明边'):
            self.stage()
        self.assertFalse(self.staged.exists())


if __name__ == '__main__':
    unittest.main()
