"""Signs a poster in its bottom border, in the poster's own lettering and darkest
ink, and saves the copy the site serves. This repo is public: never commit a
poster that hasn't been through here, or one larger than SIZE. The originals
stay in flight-poster, which is private.
"""
from pathlib import Path

from PIL import Image

SIZE = (900, 1200)
BORDER = 38  # px at SIZE; every poster has the same one
WIDTH = 104
OPACITY = .75
MARK = Image.open(Path(__file__).with_name('mark.png')).convert('L')  # from cut_mark.py
MARK = MARK.resize((WIDTH, round(WIDTH * MARK.height / MARK.width)), Image.LANCZOS)
MARK = MARK.point(lambda v: round(v * OPACITY))


def darkest_ink(im):
    """The darkest color that covers a real share of the poster."""
    small = im.resize((225, 300)).quantize(12)
    pal = small.getpalette()
    inks = [tuple(pal[i * 3:i * 3 + 3]) for n, i in small.getcolors() if n > 225 * 300 * .03]
    return min(inks, key=sum)


def save_signed(im, path):
    im = im.convert('RGB').resize(SIZE, Image.LANCZOS)
    at = (SIZE[0] - BORDER - MARK.width, SIZE[1] - BORDER // 2 - MARK.height // 2)
    im.paste(darkest_ink(im), at, MARK)
    im.save(path, quality=80, method=6)
