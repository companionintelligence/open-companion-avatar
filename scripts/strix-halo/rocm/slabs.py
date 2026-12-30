"""Pack contiguous ranges of the pinned Lite safetensors before importing torch."""

import sys
from concurrent.futures import ThreadPoolExecutor
from math import prod
from pathlib import Path
from time import perf_counter

import numpy as np
from safetensors import safe_open


def _identity(path):
    st = path.stat()
    return st.st_dev, st.st_ino, st.st_size, st.st_mtime_ns, st.st_ctime_ns


def _groups(path):
    """Use safetensors to validate ranges. A slab always ends at a tensor boundary."""
    with safe_open(path, framework="numpy") as checkpoint, path.open("rb") as f:
        offset = 8 + int.from_bytes(f.read(8), "little")
        groups = []
        size, shapes = 0, []
        for name in checkpoint.offset_keys():
            tensor = checkpoint.get_slice(name)
            if tensor.get_dtype() != "F32":
                raise ValueError("Expected the local float32 checkpoint")
            shape = tuple(tensor.get_shape())
            if prod(shape) == 0:
                raise ValueError("Unexpected empty weight")
            size += prod(shape)
            shapes.append((name, shape))
            if size >= 2**24:
                groups.append((path, offset, shapes, size))
                offset += size * 4
                size, shapes = 0, []
        if size:
            groups.append((path, offset, shapes, size))
            offset += size * 4
        if not groups or offset != path.stat().st_size:
            raise ValueError("Mismatched checkpoint size")
        return groups


def _bf16(group):
    """Round finite IEEE-754 binary32 to nearest-even BF16, as in torch.bfloat16."""
    path, offset, shapes, count = group
    bits = np.fromfile(path, dtype="<u4", count=count, offset=offset)
    if bits.size != count or not np.isfinite(bits.view("<f4")).all():
        raise ValueError("Invalid checkpoint weights")
    packed = np.empty(count, dtype="<u2")
    np.right_shift(bits, 16, out=packed, casting="unsafe")
    # Adding parity to 0x7fff makes a halfway value round to an even high word.
    packed &= 1
    bits += 0x7FFF
    bits += packed
    np.right_shift(bits, 16, out=packed, casting="unsafe")
    if np.any((packed & 0x7F80) == 0x7F80):
        raise ValueError("Weight overflow during BF16 conversion")
    return shapes, packed


def stage(path, workers=2):
    if sys.byteorder != "little":
        raise ValueError("Expected little-endian host")
    start = perf_counter()
    path = Path(path)
    identity = _identity(path)
    groups = _groups(path)
    with ThreadPoolExecutor(max_workers=workers) as executor:
        staged = list(executor.map(_bf16, groups))
    if identity != _identity(path):
        raise RuntimeError("Checkpoint changed while staging")
    print(
        "Packed", len(staged), "slabs in", round(perf_counter() - start, 3), "s", file=sys.stderr, flush=True
    )
    return staged


def load(staged, device="cpu"):
    import torch

    start = perf_counter()
    state = {}
    staged.reverse()
    while staged:
        shapes, packed = staged.pop()
        slab = torch.from_numpy(packed).view(torch.bfloat16).to(device)
        for (name, shape), view in zip(shapes, slab.split([prod(shape) for _, shape in shapes]), strict=True):
            state[name] = view.view(shape)
    print(
        "Transferred",
        len(state),
        "views to",
        device,
        "in",
        round(perf_counter() - start, 3),
        "s",
        file=sys.stderr,
        flush=True,
    )
    return state
