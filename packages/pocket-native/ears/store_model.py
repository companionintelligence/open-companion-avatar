"""Repack a pinned Vosk model for Android without model changes."""
import hashlib
from pathlib import Path
import sys
from tempfile import NamedTemporaryFile
from zipfile import ZIP_STORED, ZipFile, ZipInfo

ORIGINAL = '30f26242c4eb449f948e42cb302dd7a686cb29a3423a8367f99ff41780942498'
STORED = '35c29bcfce4b66d47bd5bc5cb065ab7bc0cf6130dfc68c0910a4d599165e4a37'


def digest(path):
    sha = hashlib.sha256()
    with path.open('rb') as file:
        for block in iter(lambda: file.read(1 << 20), b''):
            sha.update(block)
    return sha.hexdigest()


def pack(source, directory):
    if digest(source) != ORIGINAL:
        raise ValueError('Unverified original Vosk model')
    directory.mkdir(parents=True, exist_ok=True)
    previous = directory / 'en.zip'
    if previous.exists() and (previous.is_symlink() or previous.samefile(source) or digest(previous) != ORIGINAL):
        raise ValueError('Use a dedicated staging directory for PocketEars')
    with NamedTemporaryFile(dir=directory, delete=False) as scratch:
        temp = Path(scratch.name)
    try:
        with ZipFile(source) as incoming, ZipFile(temp, 'w') as output:
            for name in sorted(incoming.namelist()):
                if name.endswith('/'):
                    continue
                # Freeze timestamps, permissions, platform and order for a single
                # pinned output hash on macOS, Linux and Windows build hosts.
                entry = ZipInfo(name)
                entry.create_system = 3
                entry.external_attr = 0o600 << 16
                output.writestr(entry, incoming.read(name), compress_type=ZIP_STORED)
        if digest(temp) != STORED:
            raise ValueError('Unexpected stored Vosk model')
        temp.replace(directory / 'en.voskpack')
        # Do not ship two copies when refreshing an existing private staging area.
        if previous.exists():
            previous.unlink()
    finally:
        temp.unlink(missing_ok=True)


if __name__ == '__main__':
    pack(*map(Path, sys.argv[1:]))
