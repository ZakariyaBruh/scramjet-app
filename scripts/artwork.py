#!/usr/bin/env python3
"""Make the two kinds of picture that don't come from Printify.

  artwork.py artwork   flat artwork pictures: the poster and the desk mat's print files on a neutral
                       ground, so a visitor can read what is printed (the mockups show them small).
                       Written to catalog/images/<slug>/artwork.jpg, then listed in the catalog's gallery.
  artwork.py thumbs    the small product pictures on the home page, cut from each product's first
                       gallery picture. Written to public/img/thumbs/<slug>.webp.

Both read pod/out and catalog/images, so run pod/src/render-moon.mjs and mockups.py first.
"""
import json
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

Image.MAX_IMAGE_PIXELS = None
ROOT = Path(__file__).resolve().parent.parent
CATALOG = json.loads((ROOT / "catalog/catalog.json").read_text())
GROUND = (235, 235, 232)  # the site's surface colour


def compose(src, out, box_w, box_h, radius=0):
    art = Image.open(src).convert("RGB").resize((box_w, box_h), Image.LANCZOS)
    canvas = Image.new("RGB", (1200, 1200), GROUND)
    x, y = (1200 - box_w) // 2, (1200 - box_h) // 2
    shadow = Image.new("RGBA", (1200, 1200), (0, 0, 0, 0))
    ImageDraw.Draw(shadow).rounded_rectangle((x, y + 18, x + box_w, y + box_h + 18), radius=radius, fill=(20, 27, 48, 70))
    shadow = shadow.filter(ImageFilter.GaussianBlur(26))
    canvas.paste(shadow, (0, 0), shadow)
    mask = Image.new("L", (box_w, box_h), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, box_w - 1, box_h - 1), radius=radius, fill=255)
    canvas.paste(art, (x, y), mask)
    canvas.save(out, quality=88)
    print("wrote", out.relative_to(ROOT))


def artwork():
    for p in CATALOG["products"]:
        if "artwork" not in p:
            continue
        src = ROOT / "pod/out" / p["artwork"]
        w, h = Image.open(src).size
        out = ROOT / f"catalog/images/{p['slug']}/artwork.jpg"
        out.parent.mkdir(parents=True, exist_ok=True)
        if h > w:  # a poster: portrait, sharp corners
            compose(src, out, 700, 1050)
        else:  # a desk mat: landscape, rounded corners
            compose(src, out, 1080, round(1080 * h / w), 34)


def thumbs():
    out = ROOT / "public/img/thumbs"
    out.mkdir(parents=True, exist_ok=True)
    for p in CATALOG["products"]:
        im = Image.open(ROOT / f"catalog/images/{p['slug']}/{p['gallery'][0]}.jpg").convert("RGB")
        side = min(im.size)
        w, h = im.size
        im = im.crop(((w - side) // 2, (h - side) // 2, (w + side) // 2, (h + side) // 2)).resize((192, 192), Image.LANCZOS)
        im.save(out / f"{p['slug']}.webp", "WEBP", quality=80, method=6)
        print("wrote", (out / f"{p['slug']}.webp").relative_to(ROOT))


if __name__ == "__main__":
    action = sys.argv[1] if len(sys.argv) > 1 else ""
    if action == "artwork":
        artwork()
    elif action == "thumbs":
        thumbs()
    else:
        sys.exit(__doc__)
