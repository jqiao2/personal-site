"""Cuts mark.png, the signature watermark.py stamps on each poster, with the
woodcut lettering of the posters themselves (serigraph.py in flight-poster).

    pip install opencv-python-headless numpy pillow scipy
    python scripts/nyc-posters/cut_mark.py <flight-poster>/poster-crawler/nps/make
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, sys.argv[1])
from serigraph import Print  # noqa: E402

p = Print({'paper': '#ffffff', 'ink': '#000000'}, seed=7)
# Cut at title size, so the knife wobble is in proportion, then shrunk.
p.word('JASON QIAO', 100, 800, 100, 1000, 'ink', gap=.16)
ink = Image.fromarray((p.a == p.ink('ink')).astype(np.uint8) * 255)
ink = ink.crop(ink.getbbox())
ink.resize((400, round(400 * ink.height / ink.width)), Image.LANCZOS).save(Path(__file__).with_name('mark.png'), optimize=True)
