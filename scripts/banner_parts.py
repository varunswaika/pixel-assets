"""Draws parts of the website's banner art (its banners.py) as
letter grids, for scripts/export.ts. Nothing is drawn here: this file only
calls the banner script's own functions on blank canvases.

Usage: python3 -I scripts/banner_parts.py <path to banners.py>
Prints JSON: {name: [row, ...]}, one colour letter per pixel (the letters
of the website's valley palette), "." where nothing is drawn.
"""
import importlib.util
import json
import sys
from pathlib import Path

path = Path(sys.argv[1])
sys.argv = [str(path)]  # banners.py reads its own arguments when imported
spec = importlib.util.spec_from_file_location("banners", path)
B = importlib.util.module_from_spec(spec)
spec.loader.exec_module(B)


def blank(w, h):
    cv = B.Canvas(w, h)
    cv.px = [["."] * w for _ in range(h)]
    return cv


def trim(cv):
    rows = ["".join(r) for r in cv.px]
    ys = [y for y, r in enumerate(rows) if r.strip(".")]
    xs = [x for x in range(cv.w) if any(r[x] != "." for r in rows)]
    return [r[min(xs):max(xs) + 1] for r in rows[min(ys):max(ys) + 1]]


out = {}

# Sunflowers at three sizes, with stem and leaves.
for name, r in (("sunflower-small", 3), ("sunflower-medium", 6), ("sunflower-large", 10)):
    cv = blank(80, 80)
    B.sunflower(cv, 40, 20, r, 20 + r + 16 + r)
    out[name] = trim(cv)

# A sunflower head on its own.
cv = blank(40, 40)
B.sunflower(cv, 20, 20, 8, 20, leaves=False)
out["sunflower-head"] = trim(cv)

cv = blank(40, 20)
B.tree(cv, 20, 12)
out["tree"] = trim(cv)

for name, n in (("cloud-small", 2), ("cloud", 3), ("cloud-large", 5)):
    cv = blank(60, 30)
    B.cloud(cv, 12, 15, n)
    out[name] = trim(cv)

# The project scenes, bare (no name panel). Huffman is left out: its letters
# are sampled from Pixelify Sans.
grabbed = {}


def grab(cv, name):
    grabbed[name] = cv
    return Path(name)


B.save = grab
for name in B.MOTIFS:
    if name.lower() == "huffman":
        continue
    B.banner(name, bare=True)
    out[f"scene-{name.lower()}"] = ["".join(r) for r in grabbed[name.lower()].px]

json.dump(out, sys.stdout)
