import colorsys
import os

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def recolor(image, troop):
    image = image.convert("RGBA")
    pixels = []
    width, height = image.size
    for index, (r, g, b, alpha) in enumerate(image.getdata()):
        hue, saturation, value = colorsys.rgb_to_hsv(r / 255.0, g / 255.0, b / 255.0)
        y = index // width
        red_cloth = r > 100 and r > g * 1.45 and g > b * 1.1 and saturation > .42
        blue_cloth = b > r * 1.12 and b > g * 1.05 and saturation > .25 and value > .3
        gold_cloth = r > 150 and g > 95 and b < 105 and r < g * 1.7 and saturation > .45
        archer_red = troop == "archer" and gold_cloth and (y < height * .36 or y > height * .76)
        if alpha and (red_cloth or blue_cloth or gold_cloth):
            hue = .025 if red_cloth or blue_cloth or archer_red else .125
            saturation = max(saturation, .72)
            r, g, b = (int(round(channel * 255)) for channel in colorsys.hsv_to_rgb(hue, saturation, value))
        pixels.append((r, g, b, alpha))
    image.putdata(pixels)
    return image


if __name__ == "__main__":
    for troop in ("cavalry", "archer", "lancer", "guard"):
        source = os.path.join(ROOT, "assets", "battle", "ally-{}.png".format(troop))
        target = os.path.join(ROOT, "assets", "battle", "enemy-{}.png".format(troop))
        recolor(Image.open(source), troop).save(target, optimize=True)
