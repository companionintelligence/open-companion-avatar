"""Deterministic checks for the live packet clock. No model or GPU needed."""

import base64
import io
import json
import unittest
from types import SimpleNamespace
from unittest.mock import Mock

from stream import Turns, parse_args, select_gpu


class DeviceTest(unittest.TestCase):
    def test_one_worker_per_selected_gpu(self):
        cuda = Mock()
        cuda.device_count.return_value = 2
        cuda.get_device_properties.side_effect = [
            SimpleNamespace(gcnArchName="gfx1100:xnack-"),
            SimpleNamespace(gcnArchName="gfx1151"),
        ]
        torch = SimpleNamespace(version=SimpleNamespace(hip="6.4"), cuda=cuda)
        self.assertEqual(select_gpu(torch, 1, "gfx1100"), "gfx1100")
        cuda.get_device_properties.assert_called_once_with(1)
        cuda.set_device.assert_called_once_with(1)
        with self.assertRaises(RuntimeError):
            select_gpu(torch, 0, "gfx1100")
        for index in (-1, 2):
            with self.assertRaises(RuntimeError):
                select_gpu(torch, index, "gfx1100")
        cuda.set_device.assert_called_once_with(1)

    def test_no_unsupported_device_or_runtime(self):
        cuda = Mock()
        cuda.device_count.return_value = 1
        cuda.get_device_properties.return_value = SimpleNamespace(gcnArchName="gfx1030")
        torch = SimpleNamespace(version=SimpleNamespace(hip="6.4"), cuda=cuda)
        with self.assertRaises(RuntimeError):
            select_gpu(torch, 0)
        torch.version.hip = None
        with self.assertRaises(RuntimeError):
            select_gpu(torch, 0)
        cuda.set_device.assert_not_called()

    def test_call_profile_on_selected_gpu(self):
        args = parse_args([
            "--models", "models", "--portrait", "portrait.png",
            "--device", "1", "--arch", "gfx1100",
            "--crop", "100", "--block", "16", "--steps", "4", "--jpeg-quality", "89",
        ])
        self.assertEqual((args.device, args.arch), (1, "gfx1100"))
        self.assertEqual((args.side, args.crop, args.block, args.steps, args.jpeg_quality), (384, 100, 16, 4, 89))


class StreamTest(unittest.TestCase):
    def setUp(self):
        self.q = Turns(16)
        self.packet("start")

    def packet(self, op, pcm=b"", uid="one"):
        self.q.feed({"op": op, "id": uid, "pcm": base64.b64encode(pcm).decode()})

    def test_portrait_profiles(self):
        def settings(*options):
            args = parse_args(["--models", "models", "--portrait", "portrait.png", *options])
            return args.side, args.block, args.steps, args.jpeg_quality

        self.assertEqual(settings(), (384, 24, 4, 88))
        self.assertEqual(settings("--side", "512"), (512, 16, 2, 74))
        self.assertEqual(settings("--block", "16", "--jpeg-quality", "74"), (384, 16, 2, 74))
        self.assertEqual(settings("--steps", "3"), (384, 24, 3, 88))

    def test_portrait_clock_does_not_duplicate_the_lookahead(self):
        self.q = Turns(24)
        self.packet("start")
        signal = b"".join(bytes([n]) * 1920 for n in range(1, 55))
        self.packet("audio", signal[: 28 * 1920])
        self.assertEqual(self.q.next()[2:], (0, 24, False))
        self.packet("audio", signal[28 * 1920 :])
        self.packet("end")
        _, data, offset, frames, final = self.q.next()
        self.assertEqual((offset, frames, final), (24, 24, False))
        self.assertEqual(data[-28 * 1920 :], signal[24 * 1920 : 52 * 1920])
        _, data, offset, frames, final = self.q.next()
        self.assertEqual((offset, frames, final), (48, 6, True))
        self.assertEqual(data[-28 * 1920 :], signal[48 * 1920 :].ljust(28 * 1920, b"\0"))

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
