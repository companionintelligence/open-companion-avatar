"""Visible eyelid/iris and lip regions for the calibrated John rig."""

import fit_john as fit
from fit_john import np


def regions(camera, mask):
    """Project expression support through the *current* pose and opacity.

    Using a second render with zero RGB subtracts the dark mouth occluder.
    Eye and lip channel semantics belong to the checked John rig. Fixed screen
    rectangles would supervise the wrong pixels as the head turns.
    """
    matte = fit.initial.copy()
    matte[:, :3] = 0
    clear = fit.render(camera, matte, bg=(0, 0, 0))[0]
    for i, channels in enumerate(([1, 8, 9, 10, 11], [3, 4, 5, 6])):
        vectors = np.linalg.norm(fit.F[channels], axis=2)
        peak = vectors.max(axis=1, keepdims=True)
        weights = (vectors / np.maximum(peak, 1e-8)).max(axis=0)
        matte[:, i] = np.clip((weights - 0.08) * 3, 0, 1)
    visible = fit.render(camera, matte, bg=(0, 0, 0))[0] - clear
    return {
        name: mask * np.clip(visible[:, :, i : i + 1], 0, 1)
        for i, name in enumerate(("eyes", "lips"))
    }


def residual(target, output, mask, areas):
    """Negative RGB Huber gradient plus local, confidence-masked edge loss."""
    delta = target - output
    base = mask * np.clip(delta, -0.04, 0.04)
    # Pair only *two* labeled pixels in a feature, excluding the alpha rim,
    # occlusions and the silhouette. Do not wrap boundaries with np.roll.
    for axis in (0, 1):
        a, b = pair(base, axis)
        weights = np.maximum(
            np.minimum(*pair(areas["eyes"], axis)),
            np.minimum(*pair(areas["lips"], axis)),
        )
        diff = np.diff(delta, axis=axis)
        term = weights * np.clip(diff, -0.02, 0.02)
        a -= term
        b += term
    return base


def pair(array, axis):
    if axis == 0:
        return array[:-1], array[1:]
    return array[:, :-1], array[:, 1:]


def measure(output, target, weight):
    """Color and gradient MAE, normalized to 8-bit values inside a region."""
    delta = fit.pixels(output).astype(float) - fit.pixels(target)
    pixels = float(weight.sum())
    if pixels < 0.0007 * weight.size:
        raise ValueError("Insufficient supervised feature area")
    edges = count = 0.0
    for axis in (0, 1):
        weights = np.minimum(*pair(weight, axis))
        edges += np.sum(weights * abs(np.diff(delta, axis=axis)))
        count += weights.sum()
    if not count:
        raise ValueError("No supervised edges")
    return {
        "rgbMae": float(np.sum(weight * abs(delta)) / (3 * pixels)),
        "edgeMae": float(edges / (3 * count)),
    }


def review(hold):
    result = {}
    passed = True
    for region in ("eyes", "lips"):
        result[region] = {}
        for key in ("rgbMae", "edgeMae"):
            values = [
                [row[label][region][key] for row in hold]
                for label in ("priorDetail", "candidateDetail")
            ]
            a, b = map(lambda seq: float(np.mean(seq)), values)
            result[region][key] = {"prior": a, "candidate": b}
            passed &= b < a and all(y <= x + 0.05 for x, y in zip(*values))
    return result, bool(passed)
