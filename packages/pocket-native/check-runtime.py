"""Run a real inference check. Arguments are the runtime library and verified GGUF."""
from ctypes import CDLL, c_char_p, c_int, c_void_p, create_string_buffer
from pathlib import Path
import os
import sys
from tempfile import TemporaryDirectory
import time
from zipfile import ZipFile


def main():
    library, model = (Path(item).resolve() for item in sys.argv[1:])
    api = CDLL(str(library))

    def bind(symbol, returns, *args):
        func = getattr(api, 'pocket_' + symbol)
        func.restype = returns
        func.argtypes = list(args)
        return func

    load = bind('open', c_void_p, c_char_p, c_int)
    close = bind('close', None, c_void_p)
    reset = bind('reset', None, c_void_p)
    prepare = bind('prepare', c_int, c_void_p, c_char_p)
    begin = bind('begin', c_int, c_void_p, c_char_p, c_char_p, c_int)
    read = bind('next', c_int, c_void_p, c_char_p, c_int)
    role = b'You are June, an AI guide. Answer briefly.'
    question = b'What is the capital of Italy?'

    def ask(handle, text, system=role):
        start = time.monotonic()
        assert begin(handle, system, text, 48) == 0
        answer = bytearray()
        chunk = create_string_buffer(4096)
        while True:
            size = read(handle, chunk, len(chunk))
            assert 0 <= size <= len(chunk)
            if not size:
                break
            answer.extend(chunk.raw[:size])
        print(round((time.monotonic()-start)*1000), 'ms', answer.decode(), flush=True)
        return answer.decode().lower()

    with TemporaryDirectory() as tmp:
        root = Path(tmp)
        # Offset 58 exercises buffered loading. The longer entry starts at
        # byte 64 and exercises llama.cpp's aligned mmap path.
        for extra in ('', '123456'):
            entry = 'assets/PocketPack/model' + extra + '.gguf'
            apk = root / 'base.apk'
            with ZipFile(apk, 'w') as archive:
                archive.write(model, entry)
            for suffix in ('@', '@-1', '@12x', '@0', '@99999999999999'):
                assert not load(os.fsencode(str(apk)+suffix), 1)
            handle = load(os.fsencode(str(apk)+'@'+str(30+len(entry))), 1)
            assert handle
            try:
                assert prepare(handle, role) == prepare(handle, role) == 0
                assert 'rome' in ask(handle, question)
                assert prepare(handle, role) != 0
                assert 'italy' in ask(handle, b'Which country is it in?')
                reset(handle)
                assert begin(handle, role, b'List ten colors.', 16) == 0
                assert read(handle, create_string_buffer(4096), 4096) > 0
                assert 'rome' in ask(handle, question)
                reset(handle)
                assert prepare(handle, role)==0
                assert 'paris' in ask(handle, b'What is the capital of France?', b'You are Ravi. Be brief.')
            finally:
                close(handle)
    print('PASS: both APK offsets, invalid locations, role prefill, follow-up, cancellation and reset')


if __name__ == '__main__':
    main()
