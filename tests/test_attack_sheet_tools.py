import hashlib
import json
import runpy
import tempfile
import unittest
from io import BytesIO
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

ROOT = Path(__file__).resolve().parents[1]
ACTORS = runpy.run_path(str(ROOT / 'tools/pack-hero-attacks.py'))
GUAN_YU = runpy.run_path(str(ROOT / 'tools/extract-guan-yu-reference.py'))
PREVIEWS = runpy.run_path(str(ROOT / 'tools/preview-attack-sheet.py'))


class AttackSheetToolsTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.source = Path(temp.name) / 'source.png'

    def sheet(self, rows, cols):
        image = Image.new('RGBA', (cols * 120, rows * 120))
        draw = ImageDraw.Draw(image)
        for row in range(rows):
            for col in range(cols):
                x, y = col * 120, row * 120
                draw.rectangle((x+30, y+24, x+85, y+95-col*3), fill=(col*50, row*50, 128, 255))
        image.save(self.source)

    def test_strip_sorted_left_to_right_and_legacy_default(self):
        self.sheet(1, 4)
        strip = ACTORS['extract_cels'](self.source, 1)
        self.assertEqual(len(strip), 1)
        self.assertEqual([cel.getpixel((10, 10))[0] for cel, _ in strip[0]], [0, 50, 100, 150])
        with self.assertRaisesRegex(ValueError, 'expected 16'):
            ACTORS['extract_cels'](self.source)
        self.sheet(4, 4)
        self.assertEqual([len(row) for row in ACTORS['extract_cels'](self.source)], [4] * 4)

    def test_strip_rejects_a_2x2_sheet_and_nonzero_row(self):
        self.sheet(2, 2)
        with self.assertRaisesRegex(ValueError, '4 separate columns'):
            ACTORS['extract_cels'](self.source, 1)
        index = {'sima-yi': {'south-west': dict(file=self.source.name, job='a'*32, sourceRows=1, row=1)}}
        with self.assertRaisesRegex(ValueError, 'valid source coordinates'):
            ACTORS['pack'](index, self.source.parent, False, False)

    def test_hero_atlas_preserves_aspect_ratio_and_foot_anchor(self):
        foot_x, foot_y = 70, int(ACTORS['BODY_HEIGHT'] * 2 + 8)
        source = Image.new('RGBA', (140, foot_y + 4))
        ImageDraw.Draw(source).rectangle((10, 8, 129, foot_y - 1), fill=(155, 72, 28, 255))
        actual = ACTORS['render_tile'](source, (foot_x, foot_y), 8)
        # This source is twice the atlas body height: both axes scale by .5,
        # and the transformed foot and head land at the same points as before.
        expected = Image.new('RGBA', ACTORS['CELL'])
        ax, ay = ACTORS['ANCHOR']
        scaled = source.resize((70, source.height // 2), Image.Resampling.LANCZOS)
        expected.alpha_composite(scaled, (ax - foot_x // 2, ay - foot_y // 2))
        self.assertEqual(actual.tobytes(), expected.tobytes())

    def test_reviewed_scale_span_keeps_a_bent_pose_at_the_same_source_scale(self):
        source = Image.new('RGBA', (160, 240))
        ImageDraw.Draw(source).rectangle((44, 36, 115, 217), fill=(25, 118, 72, 255))
        span = ACTORS['BODY_HEIGHT'] * 2
        foot = (80, 220)
        bend = ACTORS['render_tile'](source, foot, 36, scale_span=span)
        expected = Image.new('RGBA', ACTORS['CELL'])
        ax, ay = ACTORS['ANCHOR']
        expected.alpha_composite(source.resize((80, 120), Image.Resampling.LANCZOS), (ax - 40, ay - 110))
        self.assertEqual(bend.tobytes(), expected.tobytes())
        self.assertNotEqual(bend.tobytes(), ACTORS['render_tile'](source, foot, 36).tobytes())
        with self.assertRaisesRegex(ValueError, 'Scale reference span'):
            ACTORS['render_tile'](source, foot, 36, scale_span=0)

    def test_isolated_windup_overrides_only_the_second_cel(self):
        self.sheet(1, 4)
        edited = self.source.with_name('windup.png')
        ink = Image.new('RGBA', (140, 120))
        draw = ImageDraw.Draw(ink)
        draw.rectangle((45, 24, 96, 96), fill=(192, 32, 80, 255))
        draw.rectangle((19, 61, 53, 71), fill=(192, 32, 80, 255))
        ink.save(edited)
        canonical = {'cao-cao': {'west': {'file': self.source.name, 'job': '1'*32,
                                           'sourceRows': 1, 'headY': [2]*4}}}
        plain = self.source.parent / 'plain'
        fixed = self.source.parent / 'fixed'
        ACTORS['pack'](canonical, self.source.parent, False, False, output=plain)
        canonical['cao-cao']['west']['windupOverride'] = {'file': edited.name, 'job': '2'*32, 'headY': 3}
        ACTORS['pack'](canonical, self.source.parent, False, False, output=fixed)
        w, h = ACTORS['CELL']
        with Image.open(plain/'cao-cao.png') as a, Image.open(fixed/'cao-cao.png') as b:
            before, after = a.convert('RGBA'), b.convert('RGBA')
            diffs = [i for i in range(32)
                     if (box := (i%4*w, i//4*h, i%4*w+w, i//4*h+h))
                     and before.crop(box).tobytes() != after.crop(box).tobytes()]
        self.assertEqual(diffs, [6*4+1])

    def test_individual_release_and_recovery_do_not_replace_ready_or_windup(self):
        self.sheet(1, 4)
        entry = {'file': self.source.name, 'job': '1'*32, 'sourceRows': 1, 'headY': [2]*4}
        index = {'cao-cao': {'north': entry}}
        plain = self.source.parent / 'plain'
        fixed = self.source.parent / 'fixed'
        ACTORS['pack'](index, self.source.parent, False, False, output=plain)
        overrides = {}
        for phase, left in (('release', 15), ('recovery', 81)):
            png = self.source.with_name(phase + '.png')
            ink = Image.new('RGBA', (140, 120))
            draw = ImageDraw.Draw(ink)
            draw.rectangle((45, 24, 96, 96), fill=(160, 38, 80, 255))
            draw.rectangle((left, 57, left+38, 72), fill=(160, 38, 80, 255))
            ink.save(png)
            overrides[phase] = {'file': png.name, 'job': '2'*32, 'headY': 3}
        entry['poseOverrides'] = overrides
        ACTORS['pack'](index, self.source.parent, False, False, output=fixed)
        w, h = ACTORS['CELL']
        with Image.open(plain/'cao-cao.png') as src, Image.open(fixed/'cao-cao.png') as dst:
            a, b = src.convert('RGBA'), dst.convert('RGBA')
        diffs = []
        for i in range(32):
            x, y = (i % 4) * w, (i // 4) * h
            box = x, y, x+w, y+h
            if a.crop(box).tobytes() != b.crop(box).tobytes():
                diffs.append(i)
        self.assertEqual(diffs, [2, 3])
        entry['poseOverrides']['ready'] = overrides['recovery']
        with self.assertRaisesRegex(ValueError, 'only windup, release and recovery'):
            ACTORS['pack'](index, self.source.parent, False, False, output=fixed)

    def test_strip_override_replaces_one_direction_without_requantizing_the_other(self):
        self.sheet(1, 4)
        common = {'file': self.source.name, 'job': '1'*32, 'sourceRows': 1, 'headY': [2]*4}
        index = {'cao-cao': {'north': dict(common), 'south': dict(common)}}
        plain, fixed = (self.source.parent / name for name in ('plain', 'fixed'))
        ACTORS['pack'](index, self.source.parent, False, False, output=plain)
        redraw = self.source.with_name('redraw.png')
        with Image.open(self.source) as original:
            pixels = np.array(original)
        pixels[pixels[:, :, 3] > 0, 1] = 212
        Image.fromarray(pixels).save(redraw)
        index['cao-cao']['north']['stripOverride'] = {'file': redraw.name, 'job': '2'*32, 'headY': [2]*4}
        ACTORS['pack'](index, self.source.parent, False, False, output=fixed)
        w, h = ACTORS['CELL']
        with Image.open(plain/'cao-cao.png') as a, Image.open(fixed/'cao-cao.png') as b:
            a, b = a.convert('RGBA'), b.convert('RGBA')
            self.assertEqual(a.crop((0,h,a.width,a.height)).tobytes(), b.crop((0,h,b.width,b.height)).tobytes())
            for i in range(4):
                box = (i*w, 0, (i+1)*w, h)
                self.assertNotEqual(a.crop(box).tobytes(), b.crop(box).tobytes())
        result = json.loads((fixed/'manifest.json').read_bytes())
        self.assertEqual(result['heroes']['hero-cao-cao']['directions'], {'north': '2'*32, 'south': '1'*32})

    def test_strip_uses_authored_ready_source_without_quantizing_its_colors(self):
        self.sheet(1, 4)
        original_ready = self.source.with_name('authored-ready.png')
        im = Image.new('RGBA', (140,120))
        draw = ImageDraw.Draw(im)
        for y in range(26,98):
            draw.line((34,y,105,y), fill=(248,y,198,255))
        im.save(original_ready)
        reference = {'file': original_ready.name, 'headY': 3}
        entry = {'file': self.source.name, 'job': '4'*32, 'sourceRows': 1, 'headY': [2]*4}
        index = {'cao-cao': {'north': {**entry, 'stripOverride': {**entry, 'readySource': reference}}}}
        out = self.source.parent / 'fixed'
        ACTORS['pack'](index, self.source.parent, False, False, output=out)
        expected = ACTORS['isolated_pose_tile'](original_ready, reference)
        w,h = ACTORS['CELL']
        with Image.open(out/'cao-cao.png') as atlas:
            self.assertEqual(atlas.convert('RGBA').crop((0,0,w,h)).tobytes(), expected.tobytes())

    def test_windup_palette_updates_only_visible_rgb_and_matches_anchor_colors(self):
        image = Image.new('RGBA', (5, 1))
        image.putdata([(119, 45, 143, 255), (119, 45, 143, 73), (54, 41, 58, 255),
                       (255, 236, 140, 255), (119, 45, 143, 0)])
        corrected = ACTORS['match_pose_palette'](image, {'772D8F': '743A91', '36293A': '2D2832'})
        self.assertEqual([corrected.getpixel((x, 0)) for x in range(5)], [(116, 58, 145, 255), (116, 58, 145, 73),
                                                     (45, 40, 50, 255), (255, 236, 140, 255), (119, 45, 143, 0)])
        with self.assertRaisesRegex(ValueError, 'source swatches changed'):
            ACTORS['match_pose_palette'](image, {'772D00': '743A91'})

    def test_cao_cao_windup_matches_the_same_facing_material_colors(self):
        # Check shipped pixels, not a visual thumbnail or only the settings.
        # For these four reviewed cels, sample opaque ink around the body and
        # avoid weapon highlights when comparing the clothing and skin ramps.
        w, h = ACTORS['CELL']
        yy, xx = np.indices((h, w))
        region = (xx > 105) & (xx < 177) & (yy > 56) & (yy < 145)
        with Image.open(ROOT / 'assets/battle/hero-attacks/cao-cao.png') as im:
            atlas = im.convert('RGBA')
        for direction in ('west', 'south', 'east', 'south-west'):
            with self.subTest(direction=direction):
                row = ACTORS['DIRECTIONS'].index(direction)
                sampled = []
                for col in (0, 1, 2):
                    cel = np.asarray(atlas.crop((col*w, row*h, (col+1)*w, (row+1)*h)), dtype=np.int16)
                    red, green, blue, alpha = cel.transpose(2, 0, 1)
                    visible = region & (alpha > 246)
                    purple = ((green > 24) & (blue > 60) & (blue > red+14)
                              & (red > green+15) & (blue > green+23))
                    skin = ((yy < 96) & (red > 180) & (green > 100) & (blue > 70)
                            & (blue < green*1.05) & (red > green*1.1))
                    cape = ((yy >= 62) & (red >= 26) & (red < 87) & (green < red)
                           & (red < green+21) & (blue > green+6) & (blue < 95))
                    colors = []
                    for material_mask in (purple, skin, cape):
                        ink = cel[visible & material_mask, :3]
                        self.assertGreater(len(ink), 100, f'missing material sample in frame {col}')
                        colors.append(tuple(np.median(ink, axis=0)))
                    sampled.append(colors)
                self.assertEqual(sampled[1], sampled[0], 'windup color jump from ready')
                self.assertEqual(sampled[1], sampled[2], 'release color jump from windup')

    def test_cao_cao_head_scale_does_not_jump_with_the_attack_phase(self):
        # Draw geometry tests cannot detect enlargement baked into art. Compare
        # Cao Cao's own crown and face within each facing, never across facings.
        # Keep out his blade, hands and cape; a sway may move the sampled ink.
        w, h = ACTORS['CELL']
        path = ROOT / 'assets/battle/hero-attacks/cao-cao.png'
        with Image.open(path) as im:
            atlas = im.convert('RGBA')
        for row, direction in enumerate(ACTORS['DIRECTIONS']):
            with self.subTest(direction=direction):
                crowns, faces = [], []
                for col in range(4):
                    cel = atlas.crop((col*w, row*h, (col+1)*w, (row+1)*h))
                    red, green, blue, alpha = np.asarray(cel, dtype=np.int16).transpose(2, 0, 1)
                    crown = (alpha > 170) & (red > 155) & (green > 105) & (red > 1.05 * green) & (blue < .83 * green)
                    _, xs = np.nonzero(crown[15:58, 105:171])
                    self.assertGreater(xs.size, 30, f'missing crown landmark in pose {col}')
                    crowns.append(int(np.ptp(xs)) + 1)
                    if direction not in ('east', 'south-east', 'south', 'south-west', 'west'):
                        continue  # Back/rear cels expose no stable face area.
                    skin = ((alpha > 180) & (red > 178) & (green > 110) & (red > 1.1 * green)
                            & (blue > 75) & (blue > .6 * green) & (blue < 1.03 * green))
                    labels, _ = ndimage.label(skin[58:97, 100:169], structure=np.ones((3, 3)))
                    sizes = np.bincount(labels.ravel())[1:]
                    self.assertTrue(sizes.size and sizes.max() > 160, f'missing face landmark in pose {col}')
                    _, xs = np.nonzero(labels == sizes.argmax() + 1)
                    faces.append(int(np.ptp(xs)) + 1)
                # Antialiasing and small changes in perspective are expected;
                # a jump larger than this visual tolerance needs a new review.
                self.assertLessEqual(max(crowns) - min(crowns), 4, f'crown widths: {crowns}')
                if faces:
                    self.assertLessEqual(max(faces) - min(faces), 4, f'face widths: {faces}')

    def test_guan_yu_reference_preserves_authored_directions_and_cleans_detached_noise(self):
        im = Image.new('RGBA', (1200, 1600))
        draw = ImageDraw.Draw(im)
        rows = [('south', 'south-east'), ('east', 'north-east'),
                ('north', 'north-west'), ('west', 'south-west')]
        for row, facings in enumerate(rows):
            for col, _ in enumerate(facings):
                x, y = 230 + col*400, 30 + row*391
                draw.rectangle((x, y, x+249, y+299), fill=(30+row, 50+col, 22, 255))
                draw.point((x+265, y+100), fill=(255, 0, 0, 14))
        im.save(self.source)
        original = hashlib.sha256(self.source.read_bytes()).hexdigest()
        out = self.source.parent / 'staged'
        GUAN_YU['extract'](self.source, out)
        self.assertEqual(hashlib.sha256(self.source.read_bytes()).hexdigest(), original)
        self.assertEqual(json.loads((out/'source.json').read_bytes())['sha256'], original)
        for row, facings in enumerate(rows):
            for col, facing in enumerate(facings):
                with Image.open(out/f'{facing}.png') as cel:
                    self.assertEqual(cel.size, (250, 300))
                    self.assertEqual(cel.getpixel((100, 100)), (30+row, 50+col, 22, 255))

    def test_noisy_preview_is_bounded_and_does_not_modify_alpha_source(self):
        noise = np.random.default_rng(32).integers(0, 256, (900, 900, 4), dtype=np.uint8)
        Image.fromarray(noise).save(self.source)
        digest = hashlib.sha256(self.source.read_bytes()).digest()
        jpg = PREVIEWS['preview'](self.source)
        self.assertLessEqual(len(jpg), 96 * 1024)
        with Image.open(BytesIO(jpg)) as review:
            self.assertEqual((review.format, review.mode), ('JPEG', 'RGB'))
            self.assertLessEqual(max(review.size), 704)
        with Image.open(BytesIO(PREVIEWS['preview'](self.source, (100, 150, 260, 270)))) as crop:
            self.assertEqual(crop.size, (160, 120))
        with self.assertRaisesRegex(ValueError, 'inside the original'):
            PREVIEWS['preview'](self.source, (0, 0, 901, 900))
        self.assertEqual(hashlib.sha256(self.source.read_bytes()).digest(), digest)


if __name__ == '__main__':
    unittest.main()
