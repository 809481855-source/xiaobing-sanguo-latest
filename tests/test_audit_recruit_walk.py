import importlib.util
import unittest
from pathlib import Path
from PIL import Image

spec = importlib.util.spec_from_file_location('audit_recruit_walk', Path(__file__).resolve().parents[1] / 'tools' / 'audit-recruit-walk.py')
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)

class AuditRecruitWalkTest(unittest.TestCase):
    def test_transparency_and_green_statistics(self):
        image = Image.new('RGBA', (184, 152))
        image.putpixel((20, 20), (100, 160, 80, 255))
        report = module.inspect(image)
        self.assertEqual(report['edge_alpha_max'], 0)
        self.assertEqual(report['bbox_alpha_gt_10'], (20, 20, 21, 21))
        self.assertEqual(report['green_rgb_median'], [100, 160, 80])
        image.putpixel((0, 1), (10, 10, 10, 4))
        self.assertEqual(module.inspect(image)['edge_alpha_max'], 4)

    def test_empty_image_has_no_color_sample(self):
        report = module.inspect(Image.new('RGBA', (184, 152)))
        self.assertIsNone(report['green_rgb_median'])
        self.assertIsNone(report['bbox_alpha_gt_10'])

if __name__ == '__main__':
    unittest.main()
