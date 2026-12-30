"""Deterministic checks for the live packet clock. No model or GPU needed."""

import base64
import io
import json
import threading
import unittest
from concurrent.futures import ThreadPoolExecutor

from stream import ENCODE_WINDOW, FrameWriter, Turns


class StreamTest(unittest.TestCase):
    def setUp(self):
        self.q = Turns(16)
        self.packet("start")

    def packet(self, op, pcm=b"", uid="one"):
        self.q.feed({"op": op, "id": uid, "pcm": base64.b64encode(pcm).decode()})

    def test_complete_blocks_keep_their_history_and_lookahead(self):
        signal = b"".join(bytes([n]) * 1920 for n in range(1, 38))
        self.packet("audio", signal[: 20 * 1920])
        self.assertEqual(self.q.next(), ("one", signal[: 20 * 1920].rjust(384000, b"\0"), 0, 16, False))
        self.packet("audio", signal[20 * 1920 :])
        self.packet("end")
        self.assertEqual(self.q.next(), ("one", signal[: 36 * 1920].rjust(384000, b"\0"), 16, 16, False))
        _, data, offset, frames, final = self.q.next()
        self.assertEqual((offset, frames, final), (32, 5, True))
        self.assertEqual(data[-52 * 1920 :], signal.ljust(52 * 1920, b"\0"))

    def test_writer_preserves_time_and_drops_a_cancelled_block(self):
        packets = []

        def save(**packet):
            packets.append(packet)

        output = FrameWriter(self.q, save, 83, lambda x, q: (x, q))
        output.put("one", 24, [1, 2])
        output.write(*output.pending.get_nowait())
        output.write("one", 26, None)
        self.assertEqual([p["event"] for p in packets], ["frame", "frame", "end"])
        self.assertEqual(packets[0]["jpeg"], (1, 83))
        self.assertEqual(packets[1]["pts_ms"], 1000)
        self.assertEqual(packets[2]["frames"], 26)
        self.packet("start", uid="two")
        output.write("one", 26, [3])
        output.write("one", 27, None)
        self.assertEqual(len(packets), 3)

    def test_guard_is_sequential_and_resets_once_per_turn(self):
        class Guard:
            def reset(self):
                self.n = 0

            def process(self, frame):
                self.n += 1
                return self.n, frame

        seen = []
        output = FrameWriter(self.q, lambda **p: seen.append(p["jpeg"]), 84, lambda f, q: f, Guard())
        output.write("one", 0, [10, 11])
        output.write("one", 2, [12])
        self.packet("start", uid="two")
        output.write("one", 3, [13])
        output.write("two", 0, [14])
        self.assertEqual(seen, [(1, 10), (2, 11), (3, 12), (1, 14)])

    def test_interrupted_during_encode_never_emits_a_late_packet(self):
        def encode(*_):
            self.packet("cancel")

        output = FrameWriter(self.q, lambda **_: self.fail("stale frame"), 74, encode)
        output.write("one", 0, [1, 2])

    def test_parallel_encoding_keeps_order_clock_and_blink_state(self):
        ready = threading.Event()
        processed = []
        sent = []
        writer_thread = threading.get_ident()

        class Guard:
            def reset(self):
                processed.append("reset")

            def process(self, frame):
                processed.append((threading.get_ident(), frame))
                return frame

        def encode(frame, quality):
            if frame == 0:
                self.assertTrue(ready.wait(2), "encoders did not overlap")
            if frame == 1:
                ready.set()
            return (frame, quality)

        with ThreadPoolExecutor(max_workers=ENCODE_WINDOW) as pool:
            output = FrameWriter(self.q, lambda **p: sent.append(p), 84, encode, Guard(), pool=pool)
            output.write("one", 0, list(range(16)))
            output.write("one", 16, [16, 17])
            output.write("one", 18, None)
        self.assertEqual(processed, ["reset"] + [(writer_thread, i) for i in range(18)])
        self.assertEqual([p["jpeg"] for p in sent[:-1]], [(i, 84) for i in range(18)])
        self.assertEqual([p["pts_ms"] for p in sent[:-1]], [i * 40 for i in range(18)])
        self.assertEqual(sent[-1], {"event": "end", "id": "one", "frames": 18})

    def test_parallel_encoding_bounds_lookahead_and_drops_pending_frames_on_cancel(self):
        encoded = []
        sent = []

        def encode(frame, quality):
            encoded.append(frame)
            return frame

        def save(**packet):
            sent.append(packet["jpeg"])
            if len(sent) == 1:
                self.packet("cancel")

        with ThreadPoolExecutor(max_workers=ENCODE_WINDOW) as pool:
            output = FrameWriter(self.q, save, 84, encode, pool=pool)
            output.write("one", 0, list(range(16)))
            output.write("one", 16, None)
            self.packet("start", uid="two")
            output.write("two", 0, [99])
        self.assertEqual(sent, [0, 99])
        self.assertTrue(set(encoded).issubset({*range(ENCODE_WINDOW), 99}))

    def test_encoder_failure_propagates_without_publishing_later_packets(self):
        def encode(frame, quality):
            if frame == 1:
                raise ValueError("JPEG failed")
            return frame

        sent = []
        with ThreadPoolExecutor(max_workers=ENCODE_WINDOW) as pool:
            output = FrameWriter(self.q, lambda **p: sent.append(p["seq"]), 84, encode, pool=pool)
            with self.assertRaisesRegex(ValueError, "JPEG failed"):
                output.write("one", 0, list(range(16)))
        self.assertEqual(sent, [0])

    def test_partial_frames_round_up(self):
        self.packet("audio", b"x" * 1922)
        self.packet("end")
        self.assertEqual(self.q.next()[2:], (0, 2, True))

    def test_cancel_drops_queued_audio_and_stale_inputs(self):
        self.packet("audio", b"y" * 48000)
        self.packet("cancel")
        self.assertFalse(self.q.active("one"))
        self.packet("start", uid="two")
        self.packet("audio", b"a" * 1200)
        self.packet("audio", b"b" * 1200, uid="two")
        self.packet("end", uid="two")
        uid, data, *rest = self.q.next()
        self.assertEqual((uid, rest), ("two", [0, 1, True]))
        self.assertEqual(set(data), {0, ord("b")})

    def test_rejects_broken_pcm_and_oversize(self):
        for data in (b"", b"x", bytes(60 * 48000 + 2)):
            with self.assertRaises(ValueError):
                self.packet("audio", data)

    def test_no_second_end_or_audio_after_end(self):
        self.packet("end")
        self.assertEqual(self.q.next()[2:], (0, 0, True))
        for op in ("end", "audio"):
            with self.assertRaises(ValueError):
                self.packet(op, b"b" * 1200)

    def test_eof_discards_the_current_turn(self):
        self.q.read(io.BytesIO(json.dumps({"op": "start", "id": "other"}).encode() + b"\n"))
        self.assertIsNone(self.q.next())
        self.assertFalse(self.q.active("other"))


if __name__ == "__main__":
    unittest.main()
