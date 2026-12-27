"""Exercise June's timestamped worker without downloading models or opening a socket."""
import base64
import json
import tempfile
import unittest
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
        misaki = Stub(en=en, espeak=Stub(EspeakFallback=Mock()))
        ort = Stub(SessionOptions=Mock(), InferenceSession=Mock(return_value=self.session))
        self.modules = patch.dict("sys.modules", onnxruntime=ort, misaki=misaki)
        self.modules.start()
        self.addCleanup(self.modules.stop)
        self.directory = patch.dict("os.environ", AVATAR_JUNE_ONNX_DIR=str(root))
        self.directory.start()
        self.addCleanup(self.directory.stop)
        self.phrase = dict(text="ab", voice="bf_emma")

    def test_first_inference_is_the_real_request_and_keeps_the_clock(self):
        synth = speech.synthesizer()
        self.session.run.assert_not_called()
        row = synth(self.phrase)
        args = self.session.run.call_args.args[1]
        self.assertEqual(args["input_ids"].tolist(), [[0, 1, 2, 0]])
        self.assertTrue(np.all(args["style"] == 3))
        self.assertEqual(row["ipa"], [[.025, "a", .025], [.05, "b", .05]])
        self.assertEqual(len(base64.b64decode(row["pcm"])), 6000)
        self.assertEqual(row["rate"], 24000)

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
