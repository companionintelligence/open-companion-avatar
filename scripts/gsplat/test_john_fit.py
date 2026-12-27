"""Check the compact portrait and its exact expression rig together, offline."""
import hashlib
import math
from pathlib import Path
import struct
import unittest


class TrainedJohn(unittest.TestCase):
    def test_pair(self):
        assets = Path(__file__).resolve().parents[2] / 'assets/avatars/drawn'
        portrait = (assets / 'gaussian-01/john.splat').read_bytes()
        rig = (assets / 'gaussian-02/john.face').read_bytes()
        self.assertEqual(len(portrait), 20018 * 32)
        self.assertEqual(hashlib.sha256(portrait).hexdigest(),
                         '67f139025896bd1cf111b8f4f23d1757bb707603c593e975bb3d500a347ec993')
        self.assertEqual(hashlib.sha256(rig).hexdigest(),
                         'd86c2d637183d47b8bf0edcc8eab387a0a09ee4a5b94977d640b74bb45dbb668')
        for x, y, z, sx, sy, sz in struct.iter_unpack('<6f8x', portrait):
            self.assertTrue(all(math.isfinite(v) for v in (x, y, z, sx, sy, sz)))
            self.assertTrue(min(sx, sy, sz) > 0)


if __name__ == '__main__':
    unittest.main()
