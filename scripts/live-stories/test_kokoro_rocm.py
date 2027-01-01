"""Run with the local call worker interpreter and its two snapshot paths."""
import base64
import os
import unittest

import numpy as np

from call_kokoro_rocm import _variable_length_norms
from speech import timed_clip
from timed_kokoro import call_voices


@unittest.skipUnless(os.getenv("CALL_KOKORO_ROCM"), "Needs the optional ROCm voice worker")
class RocmVoiceTests(unittest.TestCase):
    def test_normalization_preserves_the_original_channel_affine(self):
        import torch
        torch.set_num_threads(4)
        torch.manual_seed(83)
        norm = torch.nn.InstanceNorm1d(99, affine=True, eps=1e-4)
        with torch.no_grad():
            norm.weight.uniform_()
            norm.bias.uniform_()
        untouched = torch.nn.InstanceNorm1d(99, affine=True, track_running_stats=True)
        model = torch.nn.ModuleList([norm, untouched])
        _variable_length_norms(model, torch)
        self.assertIsNot(model[0], norm)
        self.assertIs(model[1], untouched)
        for length in (83, 217, 978):
            x = torch.rand(3, 99, length)
            torch.testing.assert_close(model[0](x), norm(x))

    def test_all_five_local_styles_emit_finite_aligned_audio(self):
        speak = call_voices(os.environ["CALL_KOKORO"], timed_clip)
        for voice, text in (
            ("af_heart", "Welcome."),
            ("af_bella", "There's a train at 2:05 PM."),
            ("am_michael", "Can I call you back?"),
            ("bf_emma", "About 25 kilometers."),
            ("bm_george", "Look out the window!"),
        ):
            with self.subTest(voice=voice):
                clip = speak(dict(voice=voice, text=text))
                self.assertEqual(clip["rate"], 24000)
                pcm = np.frombuffer(base64.b64decode(clip["pcm"]), dtype="<i2")
                peak = np.abs(pcm.astype(int)).max()
                self.assertGreater(peak, 512)
                self.assertLessEqual(peak, 31457)
                cues = clip["ipa"]
                self.assertGreater(len(cues), 2)
                for (start, _, duration), (next_start, _, _) in zip(cues, cues[1:]):
                    self.assertAlmostEqual(start + duration, next_start, places=4)
                    self.assertGreater(duration, 0)


if __name__ == "__main__":
    unittest.main()
