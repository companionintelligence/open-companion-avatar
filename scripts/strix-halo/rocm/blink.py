"""Optional causal lid repair for the front-facing Sasha 512 / 78% profile.

A two-step decode can lose both eyelid ridges and eyebrows for several frames.
Track bilateral contrast and the bridge of the nose on the *current* output.
Dampen strong crosshatching and restore lash curvature during washout.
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


def _restore(patch, strength, severe, imbalance, previous, lift=0.0):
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
    if lift:
        arc += lift * np.maximum(0, 1 - (_X / 19) ** 2)
    # The key-lit lid can keep a second, spurious ridge above the closing
    # lash. Attenuate it using the same frame's skin just above the crease.
    bright = _ramp(rgb.mean(), 118, 131) * imbalance
    blur[5:12] += (blur[4:5] - blur[5:12]) * (0.82 * bright)
    contrast = 26 + severe * 14 + bright * 30
    shade = np.exp(-0.5 * (arc / 1.45) ** 2) * _TAPER * contrast
    delta = (blur - rgb) * 0.82 - shade[:, :, None]
    patch[:] = np.clip(rgb + (_FEATHER * strength)[:, :, None] * delta + 0.5, 0, 255)
    return offset


# Restrict deblocking to the eyes and skin immediately around them.
_TY, _TX = np.mgrid[-29:13, -26:27].astype(np.float32)
_NOISE_MASK = np.clip(2.5 - (_TX / 17) ** 2 - ((_TY + 5) / 14) ** 2, 0, 1)
_COLS = np.arange(53)
_TILT = _TY * np.clip(1.4 - (_TX / 19) ** 2 - (_TY / 12) ** 2, 0.0, 1.0)
# Upper lid motion during a sustained washout. At 25 Hz it closes in
# three frames and reopens progressively. Stop as soon as contrast returns.
_LIFT = (5.5, 5.3, 2.5, 0.0, 0.0, 2.3, 3.7, 4.8, 5.6)


def _smooth(pair, step=1):
    """Separable 1:2:1 filter, optionally spaced to recover mid-scale edges."""
    b = np.pad(pair, ((0, 0), (step, step), (step, step), (0, 0)), mode="edge")
    b = b[:, :, : -2 * step] + b[:, :, 2 * step :] + 2 * b[:, :, step:-step]
    return (b[:, : -2 * step] + b[:, 2 * step :] + 2 * b[:, step:-step]) * 0.0625


def _deblock(frame, cx, cy, dark, above, below, previous, brow):
    """Correct high-frequency crosshatching paired with loss of brow detail."""
    # Key light falls on the first eye. Preserve sharp lashes, strongly
    # asymmetric lighting and poses that disagree with this crop.
    tracking = previous is not None and previous[4] >= 0
    if dark[1] < 42 or not 4 < dark[0] - dark[1] < 40:
        return None

    centers = (cx - 35, cx + 35)
    pair = np.stack([frame[cy - 29 : cy + 13, x - 26 : x + 27] for x in centers])
    gray = pair[:, :, 5:-5, 1].astype(np.float32)
    profile = gray[:, :14].mean(2)
    definition = np.ptp(profile, axis=1).mean()
    if definition >= 51:
        return None
    # Cross-differences are insensitive to a smooth gradient or straight
    # horizontal lash. Require stronger noise if the brows are still clear.
    noise = np.diff(np.diff(gray[:, 17:], axis=2), axis=1).std()
    floor = 7.2 + 1.4 * _ramp(definition, 21, 31)
    strength = _ramp(noise - floor, 0, 0.8) * (1 - _ramp(definition, 46, 51))
    if strength < 0.25:
        return None

    # Distinguish a partially hidden iris from simultaneous washout of both
    # eyes. Never draw a lash on a visible pupil just to remove noise.
    washed = dark[0] > 80 and dark[1] > 60 and above > 8 and below > 7 and definition < 33
    if tracking:
        # Once both lashes fade, one side of the trough can flatten for a
        # frame. Use aggregate contrast until either iris regains its dark
        # core. This avoids releasing and restarting the same blink.
        washed |= dark[0] > 72 and dark[1] > 53 and above + below > 13 and below > 3 and definition < 36
    full = pair.astype(np.float32)
    soft = _smooth(full)
    detail = soft - _smooth(soft, 2)
    if washed:
        phase = min(previous[4] + 1, len(_LIFT) - 1) if tracking else 0
        lift = _LIFT[phase]
        smoothing = _smooth(soft)
        fixed = smoothing + detail * 0.45
        if lift > 0:
            # Bring back broad iris contrast without the fine grid.
            middle = smoothing - _smooth(smoothing, 3)
            fixed += middle * (0.15 * min(lift / 4, 1.0))
        strength = max(strength, 0.96)
    else:
        fixed = soft + detail * 0.75
        # When the brighter upper lid fades the two apparent openings can
        # diverge. Redistribute at most 1.4 px of this frame's own detail,
        # tapering to zero at the corners. No iris or previous image is used.
        weight = (1 - _ramp(dark[1], 55, 64)) * _ramp(dark[0], 60, 69)
        if weight > 0:
            for k, scale in enumerate((0.18, -0.08)):
                rows = np.clip(_TY + 29 + _TILT * (scale * weight), 0, 40.999)
                j = rows.astype(np.int32)
                mix = (rows - j.astype(np.float32))[:, :, None]
                base = fixed[k, j, _COLS]
                fixed[k] = base + mix * (fixed[k, j + 1, _COLS] - base)

    corrected = full + (fixed - full) * _NOISE_MASK[None, :, :, None] * strength
    result = frame.copy()
    for x, patch in zip(centers, corrected):
        result[cy - 29 : cy + 13, x - 26 : x + 27] = np.clip(patch + 0.5, 0, 255)
    if not washed:
        return result, None

    # Only consecutive washed-out frames contribute to the phase. The
    # position and the actual texture of the lids are remeasured each frame.
    weight = 0.87 - lift * 0.07
    offsets = []
    for k, x in enumerate(centers):
        patch = result[cy - 12 : cy + 13, x - 23 : x + 24]
        last = previous[3][k] if phase else None
        # Ease the darker lash out of the repair sooner as the lids rise.
        heights = (0.75, 1.5) if phase > 4 else (1.0, 1.2)
        height = lift * heights[k]
        amount = weight * (0.75 if phase > 4 and k else 1.0)
        offsets.append(_restore(patch, amount, 0.5, 0.25, last, height))
    if brow is not None:
        patch = result[cy - 36 : cy - 12, cx - 65 : cx + 65]
        delta = brow.astype(np.float32) - patch
        patch[:] = np.clip(patch + _BROWS[:, :, None] * 0.63 * delta + 0.5, 0, 255)
    return result, (cx, cy, weight, offsets, phase)


_GY, _GX = np.mgrid[-24:16, -64:64].astype(np.float32)
_GRID_MASK = np.clip(2.6 - ((abs(_GX) - 35) / 18) ** 2 - ((_GY + 2) / 12) ** 2, 0, 1)
_U, _V = np.mgrid[-4:4, -4:4].astype(np.float32)
_HIGH_BAND = np.fft.ifftshift(np.clip((_U**2 + _V**2 - 3) / 3, 0, 1))


def _descreen(frame, cx, cy):
    """Suppress a repeating decoder grid when lash and brow contrast is intact."""
    cy = min(234, cy)
    patch = frame[cy - 24 : cy + 16, cx - 64 : cx + 64]
    # Average cross-differences by position in the decoder's 8-pixel tile.
    # Real edges usually cancel out. Phase-locked noise adds coherently.
    a = patch[4:37, 19:108, 1].astype(np.float32)
    cross = a[1:, 1:] + a[:-1, :-1] - a[1:, :-1] - a[:-1, 1:]
    phase = cross.reshape(4, 8, 11, 8).mean((0, 2))
    energy, total = phase.std(), cross.std()
    if energy < 4.0:
        return frame
    # A weak but unusually coherent pattern is conspicuous on soft skin.
    coherent = _ramp(energy / total, 0.66, 0.73) * _ramp(energy, 4.0, 4.6)
    strong = _ramp(energy, 4.55, 5.35) * _ramp(total, 6.7, 7.65)
    strength = max(coherent, strong)
    if strength < 0.15:
        return frame

    # Reject the low spatial frequencies of the tile, including skin tone.
    # The only source is the current RGB frame. Re-estimate on every draw.
    rgb = patch.astype(np.float32)
    tile = rgb.reshape(5, 8, 16, 8, 3).mean((0, 2))
    band = np.fft.fft2(tile, axes=(0, 1)) * _HIGH_BAND[:, :, None]
    pattern = np.fft.ifft2(band, axes=(0, 1)).real.astype(np.float32)
    clean = rgb - np.tile(pattern, (5, 16, 1))
    # Dampen residual ringing around the iris, retaining mid-scale detail.
    soft = _smooth(clean[None])
    clean += (soft[0] - clean + 0.78 * (soft - _smooth(soft, 2))[0]) * 0.68
    alpha = (_GRID_MASK * strength)[:, :, None]
    result = frame.copy()
    result[cy - 24 : cy + 16, cx - 64 : cx + 64] = np.clip(rgb + (clean - rgb) * alpha + 0.5, 0, 255)
    return result


class BlinkGuard:
    """One per encoder. Reset on a turn change, including after cancellation."""

    def __init__(self):
        self.reset()

    @property
    def active(self):
        """Whether a lash repair, as opposed to deblocking alone, is active."""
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
        if bridge.max() - p[j] < 28:
            return frame
        if not 6 <= j <= 29:
            # The eye has moved to the search edge. The lash estimate is
            # unreliable, but the wider grid measurement is still usable.
            return _descreen(frame, x + 168, j + 207) if self.calibrated else frame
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
            return _descreen(frame, cx, cy)

        # A closing lid has a narrow trough with brighter skin on *both*
        # sides. An intact iris leaves a dark tail in the intensity histogram.
        above = p[j - 5 : j - 2].mean() - p[j]
        below = p[j + 3 : j + 6].mean() - p[j]
        eyes = np.stack([gray[j - 4 : j + 5, x + d - 14 : x + d + 14] for d in (-35, 35)])
        dark = np.partition(eyes.reshape(2, -1), 12, axis=1)[:, 12]
        continuing = previous is not None and abs(previous[0] - cx) <= 4 and abs(previous[1] - cy) <= 4
        repair = _deblock(frame, cx, cy, dark, above, below, previous if continuing else None, self.brow)
        if repair is not None:
            result, self.last = repair
            return result
        # Reopening sometimes exposes a secondary dark ridge in just one
        # eye. Do not close it again unless both ridges agree with the pair.
        peaks = eyes.mean(2).argmin(1)
        if abs(dark[0] - dark[1]) > 58 or np.max(abs(peaks - 4)) > 1:
            return _descreen(frame, cx, cy)
        # Strong contrast above the lash or a visible dark iris means
        # the lid still has enough structure to leave untouched.
        if (above >= 30 and p[j] < 94) or dark.min() < 55:
            return _descreen(frame, cx, cy)
        floor = dark.mean()
        severe = _ramp(floor, 81, 93) * _ramp(p[j], 94, 106) * _ramp(above, 6, 13) * _ramp(below, 3, 7)
        mild = _ramp(floor, 61, 69) * _ramp(above, 8, 15) * _ramp(below, 12, 21)
        if continuing:
            hold = _ramp(floor, 57, 64) * _ramp(above, 8, 14) * _ramp(below, 9, 15)
            mild = max(mild, hold)
        strength = max(mild, severe)
        # Mixed contrast is ambiguous near the start and end of a blink.
        # Require a clear dip before treating one eye differently.
        imbalance = (1 - _ramp(dark.min(), 64, 70)) * (1 - severe)
        if strength < 0.35 + 0.5 * _ramp(imbalance, 0.5, 1):
            return _descreen(frame, cx, cy)

        # The brighter lid only needs the asymmetric adjustment when the
        # opposite lash still has contrast. Correct equal washout equally.
        imbalance *= 1 - _ramp(p[j], 88, 94)
        # A single ambiguous dip can also be caused by a glance. Keep the
        # original image until a second observation supports an asymmetric
        # repair. The other cases are corrected on the first frame.
        if imbalance >= 0.5 and not continuing:
            self.last = (cx, cy, 0.0, (None, None), -1)
            return _descreen(frame, cx, cy)
        offsets = []
        if continuing:
            strength = 0.8 * strength + 0.2 * previous[2]
        result = frame.copy()
        for index, xx in enumerate((cx - 35, cx + 35)):
            patch = result[cy - 12 : cy + 13, xx - 23 : xx + 24]
            last = previous[3][index] if continuing else None
            offsets.append(_restore(patch, strength, severe, imbalance, last))
        self.last = (cx, cy, strength, offsets, -1)
        if severe > 0.4 and self.brow is not None:
            # Move the recent brow strip with the face, allowing 6px of lid travel.
            patch = result[cy - 36 : cy - 12, cx - 65 : cx + 65]
            delta = self.brow.astype(np.float32) - patch
            patch[:] = np.clip(patch + _BROWS[:, :, None] * severe * 0.68 * delta + 0.5, 0, 255)
        return result
