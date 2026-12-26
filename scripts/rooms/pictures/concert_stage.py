"""Paints the billows that the smoke of the concert stage is made of, as `shows/concertStage/Plumes.tsx` reads them.

    python scripts/rooms/pictures/concert_stage.py [assets/environments/concert-stage/show-smoke.webp]

It needs numpy and Pillow. It is a cube of 64 cells that repeats on every side, laid out flat: 64 slices of 64 by 64,
eight in a row.
"""

import os
import sys

import numpy as np
from PIL import Image

N = 64
rng = np.random.default_rng(20261227)


def cells(count):
    """Where each point of the cube lies, counted in `count` cells to a side: the cell, and how far into it."""
    g = (np.arange(N) + 0.5) / N * count
    z, y, x = np.meshgrid(g, g, g, indexing='ij')
    return (z, y, x), [axis.astype(int) for axis in (z, y, x)]


def lumps(count):
    """1 at one of the seeds that are strewn in the cells, and 0 far from all of them."""
    seeds = rng.random((count, count, count, 3))
    (z, y, x), (i, j, k) = cells(count)
    best = np.full((N, N, N), 9.0, np.float32)
    for dz in (-1, 0, 1):
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                a, b, c = i + dz, j + dy, k + dx
                s = seeds[a % count, b % count, c % count]
                d = (a + s[..., 0] - z) ** 2 + (b + s[..., 1] - y) ** 2 + (c + s[..., 2] - x) ** 2
                best = np.minimum(best, d)
    return 1 - np.sqrt(best)


def soft(count):
    """Smooth noise (Ken Perlin's)."""
    ways = rng.normal(size=(count, count, count, 3))
    ways /= np.linalg.norm(ways, axis=-1, keepdims=True)
    (z, y, x), (i, j, k) = cells(count)
    fz, fy, fx = z - i, y - j, x - k
    ease = lambda t: t * t * t * (t * (t * 6 - 15) + 10)
    out = 0
    for a in (0, 1):
        for b in (0, 1):
            for c in (0, 1):
                way = ways[(i + a) % count, (j + b) % count, (k + c) % count]
                d = way[..., 0] * (fz - a) + way[..., 1] * (fy - b) + way[..., 2] * (fx - c)
                w = (ease(fz) if a else 1 - ease(fz)) * (ease(fy) if b else 1 - ease(fy))
                out = out + w * (ease(fx) if c else 1 - ease(fx)) * d
    return out


def spread(v):
    """Stretched from 0 to 1, but for the few cells that stand out most."""
    low, high = np.percentile(v, (1.5, 98.5))
    return np.clip((v - low) / (high - low), 0, 1)


mist = spread(0.6 * soft(3) + 0.3 * soft(6) + 0.15 * soft(12))
round_ = spread(0.62 * lumps(4) + 0.27 * lumps(8) + 0.13 * lumps(15))
# Round lumps where the soft noise is high: the soft one says where there is smoke, the seeds make it bulge.
billows = spread(round_ * 0.7 + mist * 0.45)

sheet = np.zeros((8 * N, 8 * N), np.uint8)
for n in range(N):
    row, column = n // 8 * N, n % 8 * N
    sheet[row : row + N, column : column + N] = np.round(billows[n] * 255)
here = os.path.dirname(os.path.abspath(__file__))
to = sys.argv[1] if len(sys.argv) > 1 else os.path.join(here, '../../../assets/environments/concert-stage/show-smoke.webp')
Image.fromarray(np.dstack([sheet] * 3)).save(to, quality=80, method=6)
