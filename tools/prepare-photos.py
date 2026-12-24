#!/usr/bin/env python3
"""Everything the site needs from a photo, worked out from photos/full.

    python3 tools/prepare-photos.py            all of them
    python3 tools/prepare-photos.py NEW.jpg    just that one

For each photo it
  - stamps your name in the full and thumb files (tools/stamp-photos.py)
  - makes photos/mid/NAME.webp, the in-between size sharp screens show in
    the gallery grid (the 700px thumb is soft on a phone, the 1600px file is
    three times heavier than the space needs)
  - records its shape and three colours (top, middle, bottom) in the
    THUMB_SIZES block of photos.js, so the page can hold the photo's place,
    in the photo's own colours, before it arrives.
"""
import os, re, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.chdir(ROOT); os.makedirs("photos/mid", exist_ok=True)
names = [os.path.basename(a) for a in sys.argv[1:]] or sorted(f for f in os.listdir("photos/full") if f.endswith(".jpg"))

# two at a time per process: stamp-photos checks every pixel, so it's the slow part
def stamp(n): subprocess.run([sys.executable, "tools/stamp-photos.py", f"photos/thumb/{n}", f"photos/full/{n}"], check=True, stdout=subprocess.DEVNULL)

def one(n):
    stamp(n)
    w, h = Image.open(f"photos/full/{n}").size
    mw = min(w, 1100 if w >= h else 880)
    out = f"photos/mid/{n[:-4]}.webp"
    subprocess.run(["cwebp", "-quiet", "-q", "78", "-m", "6", "-sharp_yuv", "-metadata", "exif,xmp",
                    "-resize", str(mw), "0", f"photos/full/{n}", "-o", out], check=True)
    im = Image.open(f"photos/thumb/{n}").convert("RGB"); tw, th = im.size
    cols = "".join("%02x%02x%02x" % im.crop((0, th * k // 3, tw, th * (k + 1) // 3)).resize((1, 1), Image.BOX).getpixel((0, 0)) for k in range(3))
    return n, tw, th, cols, os.path.getsize(out)

with ThreadPoolExecutor(8) as ex: rows = list(ex.map(one, names))

s = open("photos.js", encoding="utf-8").read()
m = re.search(r"(const THUMB_SIZES = \{\n)(.*?)(\n\};)", s, re.S)
have = dict(re.findall(r'  "([^"]+)": (\[[^\]]*\])', m.group(2)))
for n, tw, th, cols, _ in rows: have[n] = f'[{tw}, {th}, "{cols}"]'
body = "\n".join(f'  "{n}": {have[n]},' for n in sorted(have))
open("photos.js", "w", encoding="utf-8").write(s[:m.start(2)] + body + s[m.end(2):])
print(f"{len(rows)} photos ready; mid size averages {sum(r[4] for r in rows)//len(rows)//1024} KB")
