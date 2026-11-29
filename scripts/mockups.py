#!/usr/bin/env python3
"""Download every Printify mockup into catalog/images/<slug>/ and build one contact sheet
per product in .shots/mockups/ so each picture can be looked at before it is used.

  mockups.py          download what is missing and build the sheets
"""
import json
import os
import re
import subprocess
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
state_path = ROOT / "catalog/state.printify.json"
state = json.loads(state_path.read_text())
sheets = ROOT / ".shots/mockups"
sheets.mkdir(parents=True, exist_ok=True)

for slug, rec in state["products"].items():
    folder = ROOT / "catalog/images" / slug
    folder.mkdir(parents=True, exist_ok=True)
    for img in rec["images"]:
        m = re.search(r"/mockup/[^/]+/(\d+)/(\d+)/", img["src"])
        name = f"{m.group(1)}-{m.group(2)}.jpg"
        path = folder / name
        img["file"] = f"catalog/images/{slug}/{name}"
        if not path.exists():
            r = subprocess.run(["curl", "-s", "-L", "-o", str(path), "-w", "%{http_code}", img["src"]],
                               capture_output=True, text=True)
            if r.stdout != "200":
                print("failed", r.stdout, path)
    files = sorted(folder.glob("*.jpg"))
    tw, cols = 300, 5
    rows = (len(files) + cols - 1) // cols
    sheet = Image.new("RGB", (cols * tw, rows * (tw + 18)), "white")
    d = ImageDraw.Draw(sheet)
    for i, f in enumerate(files):
        im = Image.open(f).convert("RGB")
        im.thumbnail((tw, tw))
        x, y = (i % cols) * tw, (i // cols) * (tw + 18)
        sheet.paste(im, (x, y))
        d.text((x + 3, y + tw + 3), f.stem, fill="black")
    sheet.save(sheets / f"{slug}.jpg", quality=82)
    print(f"{slug}: {len(files)} pictures")
state_path.write_text(json.dumps(state, indent=2, sort_keys=True) + "\n")
