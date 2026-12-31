"""One private GGUF context per bridge. Read only JSON requests from stdin."""
import ctypes as c
import json
import os
from pathlib import Path
import re
import runpy
import sys


def load(library, pack):
    verifier = Path(__file__).resolve().parents[2] / 'packages/pocket-native/stage-pack.py'
    checks = runpy.run_path(str(verifier))
    for filename, digest in checks['FILES'].items():
        checks['verify'](pack / filename, digest)
    api = c.CDLL(str(library))
    ptr, string, integer = c.c_void_p, c.c_char_p, c.c_int
    for name, restype, args in (
        ('open', ptr, [string, integer]),
        ('begin', integer, [ptr, string, string, integer]),
        ('next', integer, [ptr, string, integer]),
        ('reset', None, [ptr]),
        ('close', None, [ptr]),
    ):
        method = getattr(api, 'pocket_' + name)
        method.restype, method.argtypes = restype, args
    ctx = api.pocket_open(os.fsencode(pack / 'model.gguf'), 1)
    if not ctx:
        raise RuntimeError('Model unavailable')
    return api, ctx


def answer(api, ctx, request):
    system = request['role'].encode('utf-8')
    question = request['question'].encode('utf-8')
    if not question or b'\0' in system or b'\0' in question:
        raise ValueError('Invalid text')
    if api.pocket_begin(ctx, system, question, 48) != 0:
        raise RuntimeError('Prompt failed')
    data = bytearray()
    buffer = c.create_string_buffer(4096)
    while True:
        size = api.pocket_next(ctx, buffer, len(buffer))
        if not size:
            break
        if not 0 < size <= len(buffer):
            raise RuntimeError('Generation failed')
        data.extend(buffer.raw[:size])
        # A fragment can end inside a decimal (3.5 inches) or UTF-8 character.
        # After a digit and period, wait for the next fragment or model EOS.
        boundary = re.search(rb'[.!?](?=\s)|[!?]$|(?<![0-9])\.$', data)
        if boundary:
            del data[boundary.end():]
            break
    return data.decode('utf-8').strip()[:320]


def main():
    library, pack = map(Path, sys.argv[1:])
    api, ctx = load(library, pack)
    try:
        print('{"ready":true}', flush=True)
        for line in sys.stdin.buffer:
            try:
                reply = answer(api, ctx, json.loads(line))
            finally:
                # Only the bridge knows which speech finished successfully.
                # Keep the weights resident and forget uncommitted text.
                api.pocket_reset(ctx)
            print(json.dumps({'reply': reply}), flush=True)
            del line, reply
    finally:
        api.pocket_close(ctx)


if __name__ == '__main__':
    main()
