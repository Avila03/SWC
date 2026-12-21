"""Gera public/assets/og/<id>.jpg (1200x630) para a prévia de links das peças. Rodar: python3 tools/og.py"""
import json, pathlib
from PIL import Image
R = pathlib.Path(__file__).resolve().parent.parent
cat = json.loads((R / "data/catalog.json").read_text())
out = R / "public/assets/og"; out.mkdir(exist_ok=True)
for p in cat["products"]:
    imgs = p.get("imagesByColor") or {}
    s = imgs.get(p.get("defaultColor")) or next(iter(imgs.values()), None)
    if not s or p.get("hidden"): continue
    bg = Image.new("RGB", (1200, 630), (16, 53, 31))
    for i, side in enumerate(["back", "front"]):
        if not s.get(side): continue
        im = Image.open(R / "public" / s[side].split("?")[0].lstrip("/")).convert("RGBA")
        im.thumbnail((560, 600)); bg.paste(im, (40 + i * 580 + (560 - im.width) // 2, (630 - im.height) // 2), im)
    bg.save(out / f"{p['id']}.jpg", quality=86); print("ok", p["id"])
