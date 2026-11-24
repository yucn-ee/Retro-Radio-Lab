"""Rebuild the lossless WebP sprites with Pillow, keeping the source PNGs intact."""

import json
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent
OUTPUT = ROOT / "optimized"
POSES = ("idle", "curious", "listening", "happy", "surprised", "sleeping", "sad", "resting")
PADDING = 14


def alpha_bounds(image, threshold):
    return image.getchannel("A").point(lambda level: 255 if level > threshold else 0).getbbox()


def prepare_sprites():
    OUTPUT.mkdir(exist_ok=True)
    sprites = {}

    for number, pose in enumerate(POSES, 1):
        source, = ROOT.glob(f"*-{number}.png")
        with Image.open(source) as png:
            image = png.convert("RGBA")
        left, top, right, bottom = alpha_bounds(image, 8)
        core_left, core_top, core_right, core_bottom = alpha_bounds(image, 128)
        crop = (
            max(0, left - PADDING),
            max(0, top - PADDING),
            min(image.width, right + PADDING),
            min(image.height, bottom + PADDING),
        )
        sprite = image.crop(crop)
        sprite.save(OUTPUT / f"{pose}.webp", lossless=True, method=6)
        sprites[pose] = {
            "source": source.name,
            "crop": [crop[0], crop[1], sprite.width, sprite.height],
            "outlineHeight": core_bottom - core_top,
            "anchor": [(core_left + core_right) / 2 - crop[0], core_bottom - crop[1]],
        }

    (OUTPUT / "sprites.json").write_text(json.dumps(sprites, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    prepare_sprites()
