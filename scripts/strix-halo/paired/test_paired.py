# /// script
# requires-python = ">=3.11"
# dependencies = ["av==19.1.0", "websockets==15.0.1"]
# ///
import contextlib
import io
from pathlib import Path
import struct
import subprocess
import tempfile
import threading
import time
import unittest

import av
from websockets.exceptions import ConnectionClosedError, InvalidStatus
from websockets.sync.client import connect

from replay import ffmpeg, gateway

base = [ffmpeg(), "-v", "error", "-nostdin", "-f", "lavfi", "-i",
        "testsrc2=s=320x180:r=30", "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000",
        "-af", "adelay=240", "-threads:v", "1"]


@contextlib.contextmanager
def session(source, stdin=None):
    with gateway(source, 0, stdin) as server:
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            yield f"ws://127.0.0.1:{server.socket.getsockname()[1]}/ws/stream?paired=1"
        finally:
            if thread.is_alive():
                server.shutdown()
            thread.join(timeout=3)


class TestPaired(unittest.TestCase):
    def test_native(self):
        with tempfile.TemporaryDirectory() as folder:
            movie = Path(folder) / "test.mp4"
            subprocess.run(base + ["-t", "1.2", "-c:v", "mpeg4", "-c:a", "aac", str(movie)], check=True)
            with session(movie) as url:
                for path, origin in [(url.split("?")[0], None), (url, "https://elsewhere.invalid")]:
                    with self.assertRaises(InvalidStatus) as denied:
                        connect(path, origin=origin, proxy=None)
                    self.assertEqual(denied.exception.response.status_code, 403)
                with connect(url, proxy=None) as ws:
                    frames = [(time.monotonic(), packet) for packet in ws]
                    self.assertEqual(ws.close_code, 1000)
                self.assertEqual(len(frames), 30)
                elapsed = frames[-1][0] - frames[0][0]
                self.assertAlmostEqual(elapsed, 29 / 25, delta=.22)
                audio = bytearray()
                flags = []
                for index, (_, packet) in enumerate(frames, 1):
                    kind, seq, flag, n = struct.unpack_from("<BIBI", packet)
                    self.assertEqual((kind, seq, n), (3, index, 3528))
                    audio.extend(packet[10:10+n])
                    flags.append(flag)
                    with av.open(io.BytesIO(packet[10+n:]), format="mjpeg") as image:
                        frame = next(image.decode(video=0))
                        self.assertEqual((frame.width, frame.height), (512, 512))
                self.assertFalse(any(flags[:5]))
                self.assertTrue(all(flags[7:]))
                samples = struct.unpack("<35280h", audio[-70560:])
                crossings = sum(a < 0 <= b for a, b in zip(samples, samples[1:]))
                self.assertAlmostEqual(crossings / .8, 440, delta=4)
                print(f"Native paired stream: {len(frames)} frames in {elapsed:.3f}s, {len(audio)//2} samples")

    def test_pipe(self):
        # Infinite source ensures playback starts before EOF. Disconnecting
        # must release the reader instead of waiting for the encoder to end.
        paced = base[:3] + ["-re"] + base[3:]
        with subprocess.Popen(paced + ["-c:v", "libvpx", "-deadline", "realtime", "-c:a", "libopus",
                                      "-cluster_time_limit", "80", "-f", "webm", "pipe:1"],
                              stdout=subprocess.PIPE, stderr=subprocess.DEVNULL) as producer:
            try:
                with session("-", producer.stdout) as url, connect(url, proxy=None) as ws:
                    for seq in range(1, 6):
                        packet = ws.recv(timeout=10)
                        self.assertEqual(struct.unpack_from("<BIBI", packet), (3, seq, 0, 3528))
                    with connect(url, proxy=None) as second:
                        with self.assertRaises(ConnectionClosedError):
                            second.recv(timeout=2)
                        self.assertEqual(second.close_code, 1013)
                    self.assertIsNone(producer.poll())
            finally:
                producer.kill()


if __name__ == "__main__":
    unittest.main()
