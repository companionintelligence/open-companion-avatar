"""Linux file-cache isolation for a dedicated, private copy of a benchmark bundle."""

import ctypes
import mmap
import os
import stat
import time


def page_bits(stream):
    """Measure private file residency without reading data pages into memory."""
    with mmap.mmap(stream.fileno(), 0, access=mmap.ACCESS_COPY) as mapping:
        count = (len(mapping) + mmap.PAGESIZE - 1) // mmap.PAGESIZE
        vector = (ctypes.c_ubyte * count)()
        libc = ctypes.CDLL(None, use_errno=True)
        if libc.mincore(
            ctypes.byref(ctypes.c_char.from_buffer(mapping)),
            ctypes.c_size_t(len(mapping)),
            vector,
        ):
            errno = ctypes.get_errno()
            raise OSError(errno, os.strerror(errno))
        return bytes(vector)


def page_counts(stream):
    bits = page_bits(stream)
    return len(bits), sum(value & 1 for value in bits)


def evict(files):
    """Request eviction of clean pages for these specific, unshared files only."""
    for path in files:
        info = path.lstat()
        if (
            not stat.S_ISREG(info.st_mode)
            or info.st_uid != os.geteuid()
            or info.st_mode & 0o077
            or info.st_nlink != 1
            or info.st_size == 0
        ):
            raise ValueError("Use an owner-only, unshared benchmark copy")
    for _ in range(10):
        for path in files:
            with path.open("rb") as f:
                os.fsync(f.fileno())
                os.posix_fadvise(f.fileno(), 0, 0, os.POSIX_FADV_DONTNEED)
        pages = resident = 0
        for path in files:
            with path.open("rb") as f:
                total, cached = page_counts(f)
            pages += total
            resident += cached
        if not resident:
            return {"pages": pages, "resident": resident}
        time.sleep(0.03)
    raise RuntimeError(f"Cold start invalid, {resident} pages still resident")


def cold_profile(binary, model):
    files = [
        path
        for path in model.iterdir()
        if path.suffix in {".raw", ".q8", ".pt", ".tsv"} or path.name == "portrait.rgb"
    ]
    files.append(binary)
    if binary.name == "halo-staged":
        files.append(binary.with_name("halo-engine.so"))
    return evict(files)
