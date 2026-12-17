"""
Texture preparation for the player character (see README.md here).

Reads MakeHuman CC0 textures (as packaged in the ara3d-data npm package)
and writes the game's textures into tools/character/.build/:
  - skin.jpg           young caucasian male skin, unchanged
  - outfit.jpg         casualsuit02 with the T-shirt re-dyed charcoal and the
                       MakeHuman logo on its chest painted out; jeans untouched
  - outfit_normal.jpg  its normal map with the logo flattened
  - shoes.jpg, hair.png, eyebrows.png, eyelashes.png, eyes.png

Usage: python3 prepTextures.py <ara3d-data>/assets/textures
"""
import os
import sys

import numpy as np
from PIL import Image, ImageFilter

SRC = sys.argv[1]
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '.build')
os.makedirs(OUT, exist_ok=True)

# the chest logo on casualsuit02's front panel (uv, top-left origin) and a margin
LOGO = (0.545, 0.16, 0.088)
SHIRT = np.array([58, 62, 66], dtype=np.float32)  # charcoal


def src(name):
    return Image.open(os.path.join(SRC, name))


def logo_mask(w, h, grow=1.0):
    yy, xx = np.mgrid[0:h, 0:w]
    cx, cy, r = LOGO[0] * w, LOGO[1] * h, LOGO[2] * w * grow
    return ((xx - cx) ** 2 + (yy - cy) ** 2) < r * r


def fill_from_ring(img, mask):
    """Replace the masked pixels with a heavy blur of the image with the mask filled by its surroundings."""
    a = np.asarray(img).astype(np.float32)
    ring = logo_mask(img.width, img.height, 1.35) & ~mask
    fill = a[ring].mean(axis=0)
    b = a.copy()
    b[mask] = fill
    blurred = np.asarray(Image.fromarray(b.astype(np.uint8)).filter(ImageFilter.GaussianBlur(img.width / 160))).astype(np.float32)
    b[mask] = blurred[mask]
    return Image.fromarray(np.clip(b, 0, 255).astype(np.uint8))


def outfit():
    diffuse = src('outfit_male_casualsuit02.jpg').convert('RGB')
    w, h = diffuse.size
    dye = src('outfit_male_casualsuit02_dye.jpg').convert('L').resize((w, h), Image.LANCZOS)
    mask = logo_mask(w, h)
    dye = fill_from_ring(dye.convert('RGB'), mask).convert('L')
    d = np.asarray(diffuse).astype(np.float32)
    s = np.asarray(dye).astype(np.float32)
    yy, xx = np.mgrid[0:h, 0:w]
    jeans = (yy > 0.41 * h) & (xx < 0.78 * w)
    # everything outside the jeans islands is T-shirt (trim and logo included) or unused background
    shirt = ~jeans
    shade = s / max(1.0, np.median(s[shirt]))
    tinted = np.clip(SHIRT[None, None, :] * shade[..., None] * 1.05, 0, 255)
    out = d.copy()
    out[shirt] = tinted[shirt]
    Image.fromarray(out.astype(np.uint8)).save(os.path.join(OUT, 'outfit.jpg'), quality=88)
    n = src('outfit_male_casualsuit02_normal.jpg').convert('RGB')
    na = np.asarray(n).copy()
    na[logo_mask(n.width, n.height)] = (128, 128, 255)
    Image.fromarray(na).resize((1024, 1024), Image.LANCZOS).save(os.path.join(OUT, 'outfit_normal.jpg'), quality=90)


def main():
    src('skin_young_caucasian_male.jpg').convert('RGB').save(os.path.join(OUT, 'skin.jpg'), quality=88)
    outfit()
    src('outfit_shoes02.jpg').convert('RGB').save(os.path.join(OUT, 'shoes.jpg'), quality=88)
    for name, out in [('hair_short02.png', 'hair.png'), ('eyebrows_eyebrow001.png', 'eyebrows.png'), ('eyelashes_eyelashes01.png', 'eyelashes.png'), ('eyes_brown.png', 'eyes.png')]:
        im = src(name).convert('RGBA')
        if im.width > 1024:
            im = im.resize((1024, 1024), Image.LANCZOS)
        im.save(os.path.join(OUT, out), optimize=True)


main()
