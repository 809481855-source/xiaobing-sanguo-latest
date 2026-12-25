"""Export the original battle PSD into transparent, individually positioned sprites."""
import argparse
import json
from pathlib import Path

from psd_tools import PSDImage

ROOT = Path(__file__).resolve().parents[1]

# Map the named PSD layers to stable runtime keys. Fixed layers support the lord,
# carry the vehicle, or contain a working cannon. Keep the PSD's paint order.
CART_LAYERS = {
    "ally": ("我方战车", {
        "我方战车投影": ("shadow", False),
        "图层 3": ("right-strut", False),
        "图层 2 拷贝 2": ("left-armor", True),
        "下方卡通战车 拷贝": ("chassis", False),
        "图层 2": ("axle", False),
        "左侧橙色装饰轮": ("decorative-wheel", False),
        "左侧尖刺轮胎": ("left-wheel", False),
        "右侧尖刺轮胎": ("right-wheel", False),
        "左侧尖刺武器装置": ("spike", False),
        "战车中部底板": ("floor", False),
        "城堡式载台": ("lord-platform", False),
        "右侧尖刺锤头部件": ("mace", True),
        "左侧橙色装饰翼": ("left-wing", False),
        "右侧橙色装饰翼": ("right-wing", False),
        "左侧主炮管": ("left-cannon", False),
        "右侧主炮管": ("right-cannon", False),
    }),
    "enemy": ("敌方战车", {
        "敌方战车投影": ("shadow", False),
        "底": ("floor", False),
        "上方卡通战车": ("chassis", False),
        "后侧棕色支架": ("rear-frame", False),
        "底部城堡底座": ("front-armor", True),
        "右侧橙色领结装饰": ("right-bow", False),
        "左侧橙色领结装饰": ("left-bow", False),
        "右侧齿轮机械装置": ("gear", False),
        "左侧机械炮装置": ("left-cannon", False),
        "顶部双烟囱部件": ("chimneys", False),
        "上层城堡垛口平台": ("lord-platform", False),
        "机器人面部主体": ("front-housing", False),
        "左侧罐体部件": ("tank", True),
        "右侧盾牌部件": ("shield", True),
    }),
}


def find(parent, name):
    matches = [layer for layer in parent if layer.name == name]
    if len(matches) != 1:
        raise ValueError(f"Expected one layer named {name!r}, found {len(matches)}")
    return matches[0]


def export(source):
    psd = PSDImage.open(source)
    if psd.size != (720, 1600):
        raise ValueError(f"PSD canvas changed: {psd.size}. Confirm sprite coordinates before exporting.")
    out = ROOT / "assets" / "battle"
    out.mkdir(exist_ok=True, parents=True)
    manifest = {"width": psd.width, "height": psd.height, "cartBounds": {}, "sprites": {}, "cartLayers": {}}

    def save(layer, key, bounds=None):
        bounds = bounds or layer.bbox
        image = layer.composite(viewport=bounds, force=True)
        if image is None:
            raise ValueError(f"Cannot render PSD layer {layer.name!r}")
        filename = f"{key}.png"
        image.save(out / filename, optimize=True)
        x0, y0, x1, y1 = bounds
        manifest["sprites"][key] = {"file": filename, "x": x0, "y": y0, "w": x1 - x0, "h": y1 - y0}

    save(find(psd, "背景"), "terrain", (0, 0, psd.width, psd.height))
    for side, (name, layer_specs) in CART_LAYERS.items():
        group = find(psd, name)
        x0, y0, x1, y1 = group.bbox
        manifest["cartBounds"][side] = {"x": x0, "y": y0, "w": x1 - x0, "h": y1 - y0}
        if len(group) != len(layer_specs) or {layer.name for layer in group} != set(layer_specs):
            raise ValueError(f"Cart layers changed in {name!r}. Update their drop rules before exporting.")
        manifest["cartLayers"][side] = []
        for layer in group:
            suffix, drops = layer_specs[layer.name]
            key = f"cart-{side}-{suffix}"
            save(layer, key)
            manifest["cartLayers"][side].append({"sprite": key, "drops": drops})
    actors = find(psd, "英雄小兵")
    heroes = find(actors, "英雄")
    previous_manifest = out / "sprites.json"
    previous = json.loads(previous_manifest.read_bytes())["sprites"] if previous_manifest.is_file() else {}
    guan_angles = out / "hero-directions/guan-yu/manifest.json"
    has_approved_guan = guan_angles.is_file() and json.loads(guan_angles.read_bytes()).get("sourceSha256")
    for key, name in [("zhuge-liang", "诸葛亮"), ("cao-cao", "曹操"), ("diao-chan", "貂蝉"),
                      ("guan-yu", "关羽"), ("liu-bei", "刘备"), ("lu-bu", "吕布"),
                      ("sima-yi", "司马懿"), ("zhang-fei", "张飞"), ("zhou-yu", "周瑜")]:
        sprite = f"hero-{key}"
        existing = previous.get(sprite, {})
        # Confirmed PNG references supersede the different costumes in the PSD.
        if existing.get("file", "").startswith("hero-portraits-current/") or existing.get("sourceSha256") or (key == "guan-yu" and has_approved_guan):
            if not existing or not (out / existing["file"]).is_file():
                raise ValueError(f"Restore {sprite} from the confirmed PNG, not this PSD")
            manifest["sprites"][sprite] = existing
        else:
            save(find(heroes, name + "及脚下投影"), sprite)
    for side, label in [("ally", "我方"), ("enemy", "敌方")]:
        army = find(actors, label + "小兵")
        for key, name in [("cavalry", "骑兵"), ("archer", "弓兵"), ("lancer", "枪兵"), ("guard", "步兵")]:
            sprite = f"{side}-{key}"
            if sprite not in previous:
                raise ValueError(f"Missing geometry for {sprite}; retired sprites must not be re-exported")
            manifest["sprites"][sprite] = previous[sprite]
    (out / "sprites.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(f"Exported {len(manifest['sprites'])} sprites to {out}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("psd", type=Path)
    export(parser.parse_args().psd)
