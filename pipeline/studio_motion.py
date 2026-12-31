"""Export an in-memory MDM XYZ sample for Avatar Studio, before serialization."""

from pathlib import Path
import operator

import numpy as np


def save_studio_take(path, motions, lengths, index=0):
    """Save a trimmed (22, 3, time) MDM clip. The source must be 20 Hz in metres."""
    if not isinstance(motions, np.ndarray) or motions.ndim != 4 or motions.shape[1:3] != (22, 3):
        raise ValueError("Use the recovered XYZ batch with shape (samples, 22, 3, frames).")
    if motions.dtype.kind != "f" or motions.dtype.itemsize not in (4, 8):
        raise ValueError("Use float32 or float64 positions.")
    index = operator.index(index)
    if not 0 <= index < motions.shape[0] or len(lengths) != motions.shape[0]:
        raise ValueError("Select a sample with a matching length.")
    frames = operator.index(lengths[index])
    if not 2 <= frames <= min(motions.shape[-1], 600):
        raise ValueError("Use 2 to 600 unpadded frames.")
    sample = np.ascontiguousarray(motions[index, :, :, :frames])
    if not np.isfinite(sample).all():
        raise ValueError("Motion contains non-finite positions.")
    target = Path(path)
    if target.suffix.lower() != ".npy":
        raise ValueError("Choose a new .npy file.")
    with target.open("xb") as stream:
        np.save(stream, sample, allow_pickle=False)
    return target
