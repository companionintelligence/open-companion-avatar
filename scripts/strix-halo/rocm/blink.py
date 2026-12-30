"""Optional causal lid repair for the front-facing Sasha 512 / 78% profile.

A two-step decode can lose both eyelid ridges and eyebrows for several frames.
Track bilateral contrast and the bridge of the nose on the *current* output.
Only when the lashes wash out, deblock the lids and reinforce their curvature.
No extra model, frame delay, iris texture, audio or reference image is needed.
"""

import numpy as np

_Y, _X = np.mgrid[-12:13, -23:24].astype(np.float32)
_FEATHER = np.clip(2 - (_X / 16) ** 2 - (_Y / 8) ** 2, 0, 1)
_TAPER = np.clip((20 - abs(_X)) / 5, 0, 1)
_BY, _BX = np.mgrid[-12:12, -65:65].astype(np.float32)
_BROWS = np.clip(1.8 - ((abs(_BX) - 39) / 25) ** 2 - (_BY / 8) ** 2, 0, 1)
_ROWS = np.arange(-2, 3, dtype=np.float32)


def _ramp(value, low, high):
    return max(0.0, min(1.0, (value - low) / (high - low)))


def _restore(patch, strength, severe, imbalance, previous):
    rgb = patch.astype(np.float32)
    # Tangential smoothing suppresses the decoder's diagonal noise without
    # spreading the dark lash across the lid.
    t = np.pad(rgb, ((1, 1), (2, 2), (0, 0)), mode="edge")
    t = (t[:, :-4] + t[:, 4:] + 2 * (t[:, 1:-3] + t[:, 3:-1]) + 3 * t[:, 2:-2]) / 9
    blur = (t[:-2] + t[2:] + 2 * t[1:-1]) * 0.25
    # Estimate the local ridge at subpixel resolution. Each eye follows its
    # own motion within two rows of the shared blink, even during a head tilt.
    values = blur[10:15, 9:-9, 1].mean(1)
    offset = np.average(_ROWS, weights=np.exp((values.min() - values) / 5))
    if previous is not None:
        # Smooth the offset relative to the moving eye pair, never the face
        # position or image. Head translation therefore stays on this frame.
        offset = 0.7 * offset + 0.3 * previous
    arc = _Y - (offset + 0.5 - 2.3 * (_X / 18) ** 2)
    # The key-lit lid can keep a second, spurious ridge above the closing
    # lash. Attenuate it using the same frame's skin just above the crease.
    bright = _ramp(rgb.mean(), 118, 131) * imbalance
    blur[5:12] += (blur[4:5] - blur[5:12]) * (0.82 * bright)
    contrast = 26 + severe * 14 + bright * 30
    shade = np.exp(-0.5 * (arc / 1.45) ** 2) * _TAPER * contrast
    delta = (blur - rgb) * 0.82 - shade[:, :, None]
    patch[:] = np.clip(rgb + (_FEATHER * strength)[:, :, None] * delta + 0.5, 0, 255)
    return offset


class BlinkGuard:
    """One per encoder. Reset on a turn change, including after cancellation."""

    def __init__(self):
        self.reset()

    @property
    def active(self):
        return self.last is not None and self.last[2] > 0

    def reset(self):
        self.calibrated = False
        self.last = None
        self.brow = None
        self.age = 0

    def process(self, frame):
        """Return an RGB uint8 frame, preserving the input buffer."""
        if frame.shape != (512, 512, 3) or frame.dtype != np.uint8:
            self.reset()
            return frame

        self.age += 1
        if self.age > 20:
            self.brow = None
        previous = self.last
        self.last = None
        # The two eyes lie about 70 px apart. Locate the brighter nose
        # bridge, then measure paired lid contrast at the corrected position.
        region = frame[207:250, 168:332]
        gray = region[:, :, 1].astype(np.float32) * 0.625 + region[:, :, 0] * np.float32(0.375)

        def rows(x):
            return (gray[:, x - 47 : x - 23].mean(1) + gray[:, x + 23 : x + 47].mean(1)) * 0.5

        j = rows(82)[5:31].argmin() + 5
        bridge = gray[j - 5 : j + 5, 62:99].mean(0)
        # Peak of a 6px window plus 4px for the off-axis key light.
        x = np.convolve(bridge, np.ones(6), "valid").argmax() + 62 + 3 + 4
        if not 67 <= x <= 94:
            return frame
        p = rows(x)
        j = p[5:31].argmin() + 5
        if not 6 <= j <= 29 or bridge.max() - p[j] < 28:
            return frame
        if not self.calibrated:
            # Require a plausible, clear open-eye frame in the expected crop.
            self.calibrated = 10 <= j <= 20 and 40 <= p[j] < 78 and p[j - 6] - p[j] > 26
            return frame

        cx, cy = x + 168, j + 207
        if p[j] < 78:
            if 50 <= p[j] < 76 and p[j - 5] - p[j] > 19:
                # Retain only the recent brow band above the open lash line.
                self.brow = frame[cy - 30 : cy - 6, cx - 65 : cx + 65].copy()
                self.age = 0
            return frame

        # A closing lid has a narrow trough with brighter skin on *both*
        # sides. An intact iris leaves a dark tail in the intensity histogram.
        above = p[j - 5 : j - 2].mean() - p[j]
        below = p[j + 3 : j + 6].mean() - p[j]
        eyes = np.stack([gray[j - 4 : j + 5, x + d - 14 : x + d + 14] for d in (-35, 35)])
        dark = np.partition(eyes.reshape(2, -1), 12, axis=1)[:, 12]
        # Reopening sometimes exposes a secondary dark ridge in just one
        # eye. Do not close it again unless both ridges agree with the pair.
        peaks = eyes.mean(2).argmin(1)
        if abs(dark[0] - dark[1]) > 58 or np.max(abs(peaks - 4)) > 1:
            return frame
        # Strong contrast above the lash or a visible dark iris means
        # the lid still has enough structure to leave untouched.
        if (above >= 30 and p[j] < 94) or dark.min() < 55:
            return frame
        floor = dark.mean()
        severe = _ramp(floor, 81, 93) * _ramp(p[j], 94, 106) * _ramp(above, 6, 13) * _ramp(below, 3, 7)
        mild = _ramp(floor, 61, 69) * _ramp(above, 8, 15) * _ramp(below, 12, 21)
        continuing = previous is not None and abs(previous[0] - cx) <= 4 and abs(previous[1] - cy) <= 4
        if continuing:
            hold = _ramp(floor, 57, 64) * _ramp(above, 8, 14) * _ramp(below, 9, 15)
            mild = max(mild, hold)
        strength = max(mild, severe)
        # Mixed contrast is ambiguous near the start and end of a blink.
        # Require a clear dip before treating one eye differently.
        imbalance = (1 - _ramp(dark.min(), 64, 70)) * (1 - severe)
        if strength < 0.35 + 0.5 * _ramp(imbalance, 0.5, 1):
            return frame

        # The brighter lid only needs the asymmetric adjustment when the
        # opposite lash still has contrast. Correct equal washout equally.
        imbalance *= 1 - _ramp(p[j], 88, 94)
        # A single ambiguous dip can also be caused by a glance. Keep the
        # original image until a second observation supports an asymmetric
        # repair. The other cases are corrected on the first frame.
        if imbalance >= 0.5 and not continuing:
            self.last = (cx, cy, 0.0, (None, None))
            return frame
        offsets = []
        if continuing:
            strength = 0.8 * strength + 0.2 * previous[2]
        result = frame.copy()
        for index, xx in enumerate((cx - 35, cx + 35)):
            patch = result[cy - 12 : cy + 13, xx - 23 : xx + 24]
            last = previous[3][index] if continuing else None
            offsets.append(_restore(patch, strength, severe, imbalance, last))
        self.last = (cx, cy, strength, offsets)
        if severe > 0.4 and self.brow is not None:
            # Move the recent brow strip with the face, allowing 6px of lid travel.
            patch = result[cy - 36 : cy - 12, cx - 65 : cx + 65]
            delta = self.brow.astype(np.float32) - patch
            patch[:] = np.clip(patch + _BROWS[:, :, None] * severe * 0.68 * delta + 0.5, 0, 255)
        return result
