#!/usr/bin/env python3
"""Verify local inputs before copying into a private native package."""
import hashlib
import shutil
import sys
from pathlib import Path

FILES = {
    'model.gguf': '1093f1331319199bbcacdbd7ecc9aa6e5678db6b55073948d0f508be90c8ab68',
    'LIQUID-LICENSE': '61d7e939a05911c765b7e98ffaa1ab5ca6c0174a65350766c25cb10197d19fc8',
    'LLAMA-LICENSE': '94f29bbed6a22c35b992c5c6ebf0e7c92f13b836b90f36f461c9cf2f0f1d010d',
}


def verify(path, expected):
    digest = hashlib.sha256()
    with path.open('rb') as source:
        for block in iter(lambda: source.read(1024 * 1024), b''):
            digest.update(block)
    if digest.hexdigest() != expected:
        raise SystemExit(f'Unverified Pocket asset: {path.name}')


if __name__ == '__main__':
    src, dest = map(Path, sys.argv[1:])
    for name, value in FILES.items():
        verify(src / name, value)
    dest.mkdir(parents=True, exist_ok=True)
    for name, value in FILES.items():
        temporary = dest / (name + '.part')
        shutil.copyfile(src / name, temporary)
        verify(temporary, value)
        temporary.replace(dest / name)
