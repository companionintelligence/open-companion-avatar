"""Exercise byte fragmentation independently of any installed model."""
from pathlib import Path
import runpy
import unittest

answer = runpy.run_path(str(Path(__file__).with_name('native-chat.py')))['answer']


class Fake:
    def __init__(self, parts):
        self.parts = iter(parts)

    def pocket_begin(self, *args):
        return 0

    def pocket_next(self, ctx, buf, size):
        part = next(self.parts, b'')
        if part is None:
            return -4
        buf[:len(part)] = part
        return len(part)


class NativeChatTest(unittest.TestCase):
    def call(self, parts):
        return answer(Fake(parts), None, {'role': 'guide', 'question': 'A disk?'})

    def test_decimals_and_split_utf8(self):
        pieces = [b'A 3.', b'5', b'\xe2', b'\x80\x91inch disk held 1', b'.', b'44 MB.', b'Extra.']
        self.assertEqual(self.call(pieces), 'A 3.5‑inch disk held 1.44 MB.')

    def test_years_and_end_of_generation(self):
        self.assertEqual(self.call([b'In 1973.', b' Next.']), 'In 1973.')
        self.assertEqual(self.call([b'In 1973.']), 'In 1973.')
        self.assertEqual(self.call([b'Yes! Correct.']), 'Yes!')

    def test_failure_discards_partial_reply(self):
        with self.assertRaises(RuntimeError):
            self.call([b'Incomplete', None])
        with self.assertRaises(UnicodeDecodeError):
            self.call([b'Incomplete \xe2'])


if __name__ == '__main__':
    unittest.main()
