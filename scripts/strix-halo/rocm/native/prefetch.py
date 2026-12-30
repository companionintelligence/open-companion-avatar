"""Profile a private Linux library copy for the optional staged worker."""

import argparse
import itertools
import mmap
import os
import re
import stat
from pathlib import Path

from disk_cold import evict, page_bits

MIB = 1 << 20
CK = "libMIOpenCKGroupedConv_gfx1151.so"


def private_libraries(root):
    owner = os.geteuid()
    info = root.lstat()
    if (
        root.resolve() != root
        or not stat.S_ISDIR(info.st_mode)
        or info.st_uid != owner
        or info.st_mode & 0o077
    ):
        raise ValueError("Use a canonical private library directory")
    files = []
    for path in sorted(root.glob("lib*.so*")):
        info = path.lstat()
        if stat.S_ISLNK(info.st_mode):
            continue  # Dynamic linker aliases are not extra copies.
        if (
            not stat.S_ISREG(info.st_mode)
            or info.st_uid != owner
            or info.st_mode & 0o077
            or info.st_nlink != 1
            or not 0 < info.st_size <= 4 << 30
            or not re.fullmatch(r"lib[A-Za-z0-9_.+-]*\.so[A-Za-z0-9_.+-]*", path.name)
        ):
            raise ValueError("Use private unshared copies of the loaded libraries")
        files.append(path)
    if root / CK not in files or len(files) > 128:
        raise ValueError("Expected the private CK file and at most 128 objects")
    return files


def ranges(bits, size):
    spans = []
    pos = 0
    for active, group in itertools.groupby(bits, key=lambda b: b & 1):
        end = min(size, pos + mmap.PAGESIZE * sum(1 for _ in group))
        if active:
            if spans and pos - spans[-1][1] <= 65536:
                spans[-1][1] = end
            else:
                spans.append([pos, end])
        pos = end
    for start, end in spans:
        for offset in range(start, end, MIB):
            yield offset, min(MIB, end - offset)


def priority(row):
    name, pos, _ = row
    if "amdhip64" in name or "CKGroup" in name:
        return 0
    if not pos:
        return 1
    if "torch" in name or "LLVM" in name:
        return 2
    return 3 if pos < 5000000 else 4


def plan(files):
    rows = []
    for file in files:
        with file.open("rb") as f:
            rows.extend(
                (file.name, off, n)
                for off, n in ranges(page_bits(f), file.stat().st_size)
            )
    if not any(row[0] == CK for row in rows):
        raise ValueError("No private CK pages observed")
    if len(rows) > 4096 or sum(row[2] for row in rows) > 1024 * MIB:
        raise ValueError("Profile exceeds worker budget")
    return sorted(rows, key=priority)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument(
        "--evict", action="store_true", help="Only from an idle benchmark copy"
    )
    mode.add_argument("--save", type=Path)
    args = parser.parse_args()
    files = private_libraries(args.directory)
    if args.evict:
        print(evict(files))
        return
    rows = plan(files)
    with args.save.open("x") as out:
        for row in rows:
            print(*row, sep="\t", file=out)


if __name__ == "__main__":
    os.umask(0o077)
    main()
