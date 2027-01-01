"""Exercise timestamped voices without downloading models or opening a socket."""
import base64
import json
import os
import tempfile
import unittest
from concurrent.futures import Future
from importlib.metadata import PackageNotFoundError
from pathlib import Path
from types import SimpleNamespace as Stub
from unittest.mock import Mock, patch

import numpy as np
import speech


class JuneTests(unittest.TestCase):
    def setUp(self):
        work = tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        root = Path(work.name).resolve()
        (root / "tokenizer.json").write_text(json.dumps({"model": {"vocab": {"a": 1, "b": 2}}}))
        (root / "voices").mkdir()
        styles = np.zeros((510, 256), dtype="<f4")
        styles[1] = 3
        styles.tofile(root / "voices/bf_emma.bin")
        self.session = Mock()
        self.session.get_outputs.return_value = ["waveform", "duration"]
        self.session.run.return_value = np.full(3000, .1), np.array([.9, 1.1, 2.1, 1.0])
        self.packaged = Mock(return_value=True)
        en = Stub(spacy=Stub(util=Stub(is_package=self.packaged)), G2P=lambda **kw: lambda s: (s, []))
        self.early = Mock(return_value=lambda text: (text[::-1], None))
        misaki = Stub(en=en, espeak=Stub(EspeakFallback=Mock(), EspeakG2P=self.early))
        ort = Stub(SessionOptions=Mock(), InferenceSession=Mock(return_value=self.session))
        self.ort = ort
        self.modules = patch.dict("sys.modules", onnxruntime=ort, misaki=misaki)
        self.modules.start()
        self.addCleanup(self.modules.stop)
        self.directory = patch.dict("os.environ", AVATAR_JUNE_ONNX_DIR=str(root), AVATAR_JUNE_FAST_G2P="0")
        self.directory.start()
        self.addCleanup(self.directory.stop)
        self.phrase = dict(text="ab", voice="bf_emma")

    def test_first_inference_is_the_real_request_and_keeps_the_clock(self):
        synth = speech.synthesizer()
        self.early.assert_not_called()
        self.session.run.assert_not_called()
        row = synth(self.phrase)
        args = self.session.run.call_args.args[1]
        self.assertEqual(args["input_ids"].tolist(), [[0, 1, 2, 0]])
        self.assertTrue(np.all(args["style"] == 3))
        self.assertEqual(row["ipa"], [[.025, "a", .025], [.05, "b", .05]])
        self.assertEqual(len(base64.b64decode(row["pcm"])), 6000)
        self.assertEqual(row["rate"], 24000)

    @patch.dict("os.environ", AVATAR_JUNE_FAST_G2P="1")
    @patch("importlib.metadata.version", return_value="3.8")
    def test_progressive_switches_only_between_phrases_and_preserves_the_clock(self, version):
        loading = Future()
        with patch("timed_kokoro._background_english", return_value=loading):
            synth = speech.synthesizer()
        version.assert_called_with("en_core_web_sm")
        self.early.assert_called_once_with("en-gb")
        self.session.run.assert_not_called()
        first = synth(self.phrase)
        self.assertEqual(first["ipa"], [[.025, "b", .025], [.05, "a", .05]])
        self.assertEqual(self.session.run.call_args.args[1]["input_ids"].tolist(), [[0, 2, 1, 0]])
        loading.set_result(lambda text: (text, []))
        second = synth(self.phrase)
        self.assertEqual(second["ipa"], [[.025, "a", .025], [.05, "b", .05]])
        self.assertEqual(len(first["pcm"]), len(second["pcm"]))
        self.assertEqual(self.session.run.call_count, 2)

    @patch.dict("os.environ", AVATAR_JUNE_FAST_G2P="1")
    def test_progressive_never_silently_loses_the_dictionary(self):
        with patch("importlib.metadata.version", side_effect=PackageNotFoundError):
            with self.assertRaisesRegex(RuntimeError, "offline"):
                speech.synthesizer()
        self.early.assert_not_called()
        failed = Future()
        failed.set_exception(RuntimeError("dictionary load failed"))
        with patch("importlib.metadata.version", return_value="3.8"), \
                patch("timed_kokoro._background_english", return_value=failed):
            with self.assertRaisesRegex(RuntimeError, "dictionary load failed"):
                speech.synthesizer()(self.phrase)
        self.session.run.assert_not_called()

    def test_no_voice_switch_or_incomplete_clip(self):
        synth = speech.synthesizer()
        for change in [dict(voice="af_heart"), dict(text=" "), dict(text="z"), dict(text="a"*321)]:
            with self.assertRaises(ValueError):
                synth({**self.phrase, **change})
        self.session.run.assert_not_called()
        for audio, frames in [(np.ones(3000), [1, 1, 1, 1]), (np.ones(2400), [1, 1, np.nan, 1]),
                              (np.zeros(2400), [1]*4), (np.ones(2400)*np.nan, [1]*4)]:
            self.session.run.return_value = audio, np.array(frames)
            with self.assertRaises(ValueError):
                synth(self.phrase)

    def test_call_voices_share_one_model_and_match_the_language_and_duration(self):
        from timed_kokoro import call_voices
        root = Path(os.environ["AVATAR_JUNE_ONNX_DIR"])
        for name in ("af_heart", "am_michael", "bm_george", "af_bella"):
            np.ones((510, 256), dtype="<f4").tofile(root / ("voices/" + name + ".bin"))
        with patch("timed_kokoro._english", side_effect=lambda british: (
            lambda text: ("ab" if british else "ba", []))) as g2p:
            speak = call_voices(str(root), speech.timed_clip)
            for voice in ("af_heart", "bf_emma", "am_michael", "bm_george", "af_bella"):
                audio = speak({"text": "A greeting!", "voice": voice})
                self.assertEqual(audio["ipa"][0][1], "a" if voice.startswith("b") else "b")
                self.assertEqual(audio["rate"], 24000)
                self.assertEqual(len(base64.b64decode(audio["pcm"])), 6000)
            self.assertEqual(g2p.call_count, 2)
            self.ort.InferenceSession.assert_called_once()
            with self.assertRaises(ValueError):
                speak({"text": "No.", "voice": "../unknown"})

    def test_call_readings_and_breaths_are_punctuation_aware(self):
        from timed_kokoro import delivery
        text, rate, breath = delivery("Try it — e.g. at 2:05 PM.", 1.0)
        self.assertEqual(text, "Try it, for example at 2 oh 5 PM.")
        self.assertEqual(delivery("Is it 4:00 pm?", 1.0)[0], "Is it 4 pm?")
        self.assertEqual(delivery("See https://example.org/help.", 1.0)[0],
                         "See example dot org slash help.")
        self.assertEqual(delivery("I’d pay $2.50.", 1.0)[0], "I’d pay $2.50.")
        self.assertLess(delivery("If that works,", 1.0)[2], breath)
        self.assertLess(delivery("Does it?", 1.0)[1], rate)
        self.assertGreater(delivery("Great!", 1.0)[1], rate)

    def test_missing_dictionary_or_untimed_model_stops_startup(self):
        self.packaged.return_value = False
        with self.assertRaises(RuntimeError):
            speech.synthesizer()
        self.packaged.return_value = True
        self.session.get_outputs.return_value = ["waveform"]
        with self.assertRaises(ValueError):
            speech.synthesizer()


if __name__ == "__main__":
    unittest.main()
