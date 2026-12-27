"""Paints the gas round the black hole of the star deck, as `shows/starDeck/hole.ts` reads it.

    python scripts/rooms/pictures/star_deck_gas.py [assets/environments/star-deck/show-gas.webp]

It needs numpy and Pillow. From left to right the picture goes once round the hole, and from top to bottom outward, by
the logarithm of the distance, from 2.1 to 13.2 times the size of the hole. Red holds the great clumps, green the
threads, blue the dust that lies over them. All of it is drawn out along a spiral, because what is farther in goes
round faster.
"""

import os
import sys

import numpy as np
from PIL import Image

W, H = 1024, 256
LOW, HIGH = np.log(2.1), np.log(13.2)
STEP = (HIGH - LOW) / H
# Rows of noise above and below the picture, so that its two edges have nothing in common.
PAD = 64
rng = np.random.default_rng(1969)
lr = LOW + (np.arange(H) + 0.5) * STEP


def layer(high, long, pull, slope=1.5):
    """Lumps `high` (in log r) and `long` (radians), sheared by `pull` radians for each unit of log r."""
    rows = H + 2 * PAD
    f = np.fft.fft2(rng.standard_normal((rows, W)))
    ky = np.fft.fftfreq(rows) * 2 * np.pi / STEP
    kx = np.fft.fftfreq(W) * W
    k = np.hypot(ky[:, None] * high, kx[None, :] * long)
    f *= k**slope * np.exp(-(k**2) / 2)
    f = np.fft.ifft(f, axis=0)[PAD : PAD + H]
    f *= np.exp(-1j * kx[None, :] * pull * (lr - LOW)[:, None])
    out = np.fft.ifft(f, axis=1).real
    return out / out.std()


def norm(x):
    return (x - x.mean(axis=1, keepdims=True)) / x.std(axis=1, keepdims=True)


def layers(long, *each):
    """Several of them, each (high, pull, amount), and all `long` as so many times their height."""
    return norm(sum(layer(high, long(high), pull) * amount for high, pull, amount in each))


def warped(x, dy, dx):
    """x looked up `dy` rows and `dx` columns away."""
    yy, xx = np.mgrid[0:H, 0:W].astype(float)
    yy, xx = np.clip(yy + dy, 0, H - 1.001), (xx + dx) % W
    j, i = yy.astype(int), xx.astype(int)
    fy, fx = yy - j, xx - i
    i1 = (i + 1) % W
    return (x[j, i] * (1 - fx) + x[j, i1] * fx) * (1 - fy) + (x[j + 1, i] * (1 - fx) + x[j + 1, i1] * fx) * fy


bands = layers(lambda high: 0.9, (0.20, 7, 1.0), (0.11, 9, 0.8), (0.06, 8, 0.5))
clumps = layers(lambda high: high * 1.6, (0.34, 1.6, 1.0), (0.2, 2.4, 0.8), (0.12, 2.6, 0.5))
lumps = layers(lambda high: high * 1.3, (0.13, 1.2, 1), (0.10, 2.4, 1), (0.07, 3.2, 0.9), (0.05, 2.2, 0.6))
fine = layers(lambda high: high * 1.8, (0.045, 2.0, 1.0), (0.034, 3.4, 1.0), (0.024, 2.6, 0.8), (0.016, 3.6, 0.6))
calm = norm(layer(0.3, 0.5, 2.0))
wy, wx = norm(layer(0.22, 0.3, 1.0)), norm(layer(0.22, 0.3, 1.0))
detail = 0.9 * lumps + 0.8 * fine * np.exp(0.55 * calm - 0.3) + bands
detail = norm(warped(detail, wy * 0.04 / STEP, wx * 0.09 * W / 6.283))
big = norm(0.45 * clumps + 0.55 * bands * 1.2)
dust = layers(lambda high: high * 2.2, (0.16, 3, 1.0), (0.08, 3.6, 0.8), (0.04, 3.2, 0.5))
dust = norm(warped(dust, wy * 0.04 / STEP, 0))

picture = np.clip(0.5 + np.dstack([big, detail, dust]) / 5.6, 0, 1)
here = os.path.dirname(os.path.abspath(__file__))
to = sys.argv[1] if len(sys.argv) > 1 else os.path.join(here, '../../../assets/environments/star-deck/show-gas.webp')
Image.fromarray((picture * 255 + 0.5).astype(np.uint8)).save(to, quality=82, method=6)
