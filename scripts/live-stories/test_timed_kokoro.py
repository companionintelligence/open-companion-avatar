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
        self.directory = patch.dict("os.environ", AVATAR_JUNE_ONNX_DIR=str(root), AVATAR_JUNE_FAST_G2P="0",
                                    AVATAR_JUNE_COLD_START="0", CALL_KOKORO_ROCM="")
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

    @patch.dict("os.environ", AVATAR_JUNE_FAST_G2P="1", AVATAR_JUNE_COLD_START="1")
    @patch("importlib.metadata.version", return_value="3.8")
    def test_dictionary_waits_for_a_complete_real_clip(self, version):
        loading = Future()
        with patch("timed_kokoro._background_english", return_value=loading) as load:
            synth = speech.synthesizer()
            version.assert_called_once_with("en_core_web_sm")
            options = self.ort.SessionOptions.return_value.add_session_config_entry
            options.assert_any_call("session.intra_op.allow_spinning", "1")
            options.assert_any_call("session.force_spinning_stop", "1")
            load.assert_not_called()
            with self.assertRaises(ValueError):
                synth({**self.phrase, "text": ""})
            self.session.run.assert_not_called()
            load.assert_not_called()
            first = synth(self.phrase)
            self.assertEqual(first["ipa"], [[.025, "b", .025], [.05, "a", .05]])
            load.assert_called_once_with()
            self.assertEqual(synth(self.phrase)["ipa"], first["ipa"])
            loading.set_result(lambda text: (text, []))
            self.assertEqual(synth(self.phrase)["ipa"], [[.025, "a", .025], [.05, "b", .05]])
            load.assert_called_once_with()

    @patch.dict("os.environ", AVATAR_JUNE_FAST_G2P="1", AVATAR_JUNE_COLD_START="1")
    @patch("importlib.metadata.version", return_value="3.8")
    def test_deferred_dictionary_failure_stops_the_next_clip(self, version):
        loading = Future()
        with patch("timed_kokoro._background_english", return_value=loading):
            synth = speech.synthesizer()
            synth(self.phrase)
            loading.set_exception(RuntimeError("dictionary load failed"))
            with self.assertRaisesRegex(RuntimeError, "dictionary load failed"):
                synth(self.phrase)
            self.session.run.assert_called_once()

    @patch.dict("os.environ", AVATAR_JUNE_COLD_START="1")
    def test_cold_option_requires_progressive_mode(self):
        speech.synthesizer()
        self.early.assert_not_called()
        options = self.ort.SessionOptions.return_value.add_session_config_entry
        options.assert_called_once_with("session.intra_op.allow_spinning", "0")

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

    def test_call_style_controls_delivery_without_retiming_output(self):
        speak = self.call_bank()
        rates = []
        for style in ("calm", "warm", None, "direct", "bright"):
            result = speak({"text": "ab", "voice": "bf_emma", "style": style})
            rates.append(float(self.session.run.call_args.args[1]["speed"][0]))
            self.assertEqual(result["rate"], 24000)
        self.assertEqual(sorted(set(rates)), rates)
        with self.assertRaises(ValueError):
            speak({"text": "ab", "voice": "bf_emma", "style": "unlisted"})

    @patch.dict("os.environ", CALL_KOKORO_ROCM="/local/weights")
    def test_call_gpu_preserves_style_tokens_and_timing_and_is_never_used_by_june(self):
        predict = Mock(return_value=self.session.run.return_value)
        with patch("call_kokoro_rocm.load", return_value=predict) as load:
            speech.synthesizer()(self.phrase)
            load.assert_not_called()
            reply = self.call_bank()(self.phrase)
            load.assert_called_once_with("/local/weights", {"a": 1, "b": 2})
        tokens, style, rate = predict.call_args.args
        self.assertEqual(tokens.tolist(), [[0, 1, 2, 0]])
        self.assertTrue(np.all(style == 3))
        self.assertEqual(rate, 1.0)
        self.assertEqual(reply["ipa"], [[.025, "a", .025], [.05, "b", .05]])
        self.ort.InferenceSession.assert_called_once()

    def test_call_gpu_rejects_wrong_snapshot_before_loading_torch(self):
        from call_kokoro_rocm import load
        with self.assertRaisesRegex(ValueError, "absolute"):
            load("relative", {})
        root = Path(os.environ["AVATAR_JUNE_ONNX_DIR"])
        (root / "config.json").write_text("{}")
        with self.assertRaisesRegex(ValueError, "config.json"):
            load(str(root), {})

    def call_bank(self):
        from timed_kokoro import call_voices
        root = Path(os.environ["AVATAR_JUNE_ONNX_DIR"])
        for name in ("af_heart", "am_michael", "bm_george", "af_bella"):
            np.ones((510, 256), dtype="<f4").tofile(root / ("voices/" + name + ".bin"))
        return call_voices(str(root), speech.timed_clip)

    def test_call_voices_share_one_model_and_match_the_language_and_duration(self):
        with patch("timed_kokoro._english", side_effect=lambda british: (
            lambda text: ("ab" if british else "ba", []))) as g2p:
            speak = self.call_bank()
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

    def test_call_clock_readings_keep_scores_timestamps_and_ratios(self):
        from timed_kokoro import delivery
        for source, spoken in [
            ("Meet at 2:05.", "Meet at 2 oh 5."),
            ("It's 10:00.", "It's 10 o'clock."),
            ("By 08:30am or 4pm.", "By 8 30 am or 4 pm."),
            ("Start at 8:05 a.m.", "Start at 8 oh 5 a.m."),
            ("A 1:30 ratio.", "A 1:30 ratio."),
            ("Pause at 1:02:34.", "Pause at 1:02:34."),
            ("At 12:65?", "At 12:65?"),
        ]:
            self.assertEqual(delivery(source, 1.)[0], spoken)

    def test_call_24_hour_times_need_a_clock_cue(self):
        from timed_kokoro import delivery
        for source, spoken in [
            ("Meet at 14:05?", "Meet at 2 oh 5 PM?"),
            ("By 23:00.", "By 11 PM."),
            ("It's 00:00.", "It's midnight."),
            ("After 00:15.", "After 12 15 AM."),
            ("Score 19:12.", "Score 19:12."),
            ("At 24:61.", "At 24:61."),
            ("Skip to 13:25:00.", "Skip to 13:25:00."),
            ("Pause at 14:05.", "Pause at 14:05."),
        ]:
            self.assertEqual(delivery(source, 1.)[0], spoken)

    def test_call_clock_ranges_read_both_times_and_keep_playback_positions(self):
        from timed_kokoro import delivery
        for source, spoken in [
            ("I'm free from 9:00 to 11:00.", "I'm free from 9 to 11."),
            ("Between 8:05 and 10:30?", "Between 8 oh 5 and 10 30?"),
            ("Open 9am–5pm.", "Open 9 am to 5 pm."),
            ("From 14:00–16:15.", "From 2 PM to 4 15 PM."),
            ("Try 9:30-10:30 AM.", "Try 9 30 to 10 30 AM."),
            ("Compare 1:30 and 2:30 ratios.", "Compare 1:30 and 2:30 ratios."),
            ("Play from 1:05 to 1:30.", "Play from 1:05 to 1:30."),
            ("Pause at 1:23:45.", "Pause at 1:23:45."),
        ]:
            self.assertEqual(delivery(source, 1.)[0], spoken)

    def test_call_fractions_and_duration_ranges_preserve_other_slashes_and_hyphens(self):
        from timed_kokoro import delivery
        for source, spoken in [
            ("Add 1/2 cup of milk.", "Add half a cup of milk."),
            ("Use 2½ cups.", "Use 2 and a half cups."),
            ("Add 1 1/4 teaspoons.", "Add 1 and a quarter teaspoons."),
            ("Wait 3/4 hour.", "Wait three quarters of an hour."),
            ("It takes 5-10 minutes.", "It takes 5 to 10 minutes."),
            ("It’s 5-10°C.", "It’s 5 to 10 degrees Celsius."),
            ("Expect −10–−5°C.", "Expect minus 10 to minus 5 degrees Celsius."),
            ("Order A-5-10, due 1/2/27.", "Order A-5-10, due 1/2/27."),
            ("Subtract 5-3.", "Subtract 5-3."),
            ("A 5-minute walk.", "A 5-minute walk."),
        ]:
            self.assertEqual(delivery(source, 1.)[0], spoken)

    def test_call_price_ranges_keep_both_currencies_and_decimal_parts(self):
        from timed_kokoro import delivery
        for source, spoken in [
            ("Around $5–$10?", "Around $5 to $10?"),
            ("Try €0.99-1.49.", "Try €0.99 to €1.49."),
            ("It's £1,500-£2,000!", "It's £1,500 to £2,000!"),
            ("Only $0.05.", "Only $0.05."),
            ("Subtract $5 - $2.", "Subtract $5 - $2."),
            ("Code A$5-10.", "Code A$5-10."),
            ("Cost $3-4.123?", "Cost $3-4.123?"),
            ("$5-€10", "$5-€10"),
        ]:
            self.assertEqual(delivery(source, 1.)[0], spoken)

    def test_call_calendar_dates_use_ordinals_only_for_recognizable_days(self):
        from timed_kokoro import delivery
        for source, spoken in [
            ("On May 23, 2027?", "On May 23rd, 2027?"),
            ("March 11 at 2pm.", "March 11th at 2 pm."),
            ("June 02!", "June 2nd!"),
            ("August 31.", "August 31st."),
            ("February 29, 2028.", "February 29th, 2028."),
            ("February 29, 2027.", "February 29, 2027."),
            ("May 5 people come?", "May 5 people come?"),
            ("March 3 miles.", "March 3 miles."),
            ("Use March 1.5.", "Use March 1.5."),
            ("May 2027.", "May 2027."),
            ("June 2nd.", "June 2nd."),
        ]:
            self.assertEqual(delivery(source, 1.)[0], spoken)

    def test_call_decorative_reactions_cannot_override_a_finished_question(self):
        from timed_kokoro import delivery
        for text in ["Ready? 🙌🏼", "Ready? 🤔", "Ready? 👍🏾", "Ready? :)"]:
            self.assertEqual(delivery(text, 1.), delivery("Ready?", 1.))
        self.assertEqual(delivery("Great job! 👏👏", 1.), delivery("Great job!", 1.))
        self.assertEqual(delivery("Use 👍 here.", 1.)[0], "Use 👍 here.")
        self.assertEqual(delivery("Pick 👍.", 1.)[0], "Pick 👍.")

    def test_call_decorative_smiles_do_not_become_extra_words_or_change_question_pitch(self):
        from timed_kokoro import delivery
        self.assertEqual(delivery("Are you ready?😊", 1.), delivery("Are you ready?", 1.))
        self.assertEqual(delivery("Of course! 🙂", 1.), delivery("Of course!", 1.))
        self.assertEqual(delivery("What does 😊 mean?", 1.)[0], "What does 😊 mean?")
        self.assertEqual(delivery("Pick 😊.", 1.)[0], "Pick 😊.")

    def test_call_abbreviation_keeps_a_single_sentence_boundary_in_the_model_input(self):
        root = Path(os.environ["AVATAR_JUNE_ONNX_DIR"])
        (root / "tokenizer.json").write_text(json.dumps({"model": {"vocab": {"a": 1, ".": 2}}}))
        def predict(outputs, inputs):
            count = inputs["input_ids"].size
            return np.full(600 * count, .1), np.ones(count)
        self.session.run.side_effect = predict
        for pronounced in ("a", "a."):
            with patch("timed_kokoro._english", return_value=lambda text: (pronounced, [])):
                row = self.call_bank()({"text": "At 8 a.m.", "voice": "af_heart"})
                self.assertEqual("".join(p[1] for p in row["ipa"]), "a.")

    def test_call_measurements_expand_without_changing_dates_or_identifiers(self):
        from timed_kokoro import delivery
        for source, spoken in [
            ("Add 250ml to 1 kg.", "Add 250 milliliters to 1 kilogram."),
            ("About 2.5 km in 15–20 min.", "About 2.5 kilometers in 15 to 20 minutes."),
            ("It takes 300-500 ms.", "It takes 300 to 500 milliseconds."),
            ("Try a 5 km walk.", "Try a 5 kilometer walk."),
            ("A 2–3 min break.", "A 2 to 3 minute break."),
            ("At 60 km/h or 1 mph?", "At 60 kilometers per hour or 1 mile per hour?"),
            ("It's 5 cm by 1 cm.", "It's 5 centimeters by 1 centimeter."),
            ("A 10 mg/ml solution.", "A 10 mg/ml solution."),
            ("Use v1.5kg on 2027-01-02.", "Use v1.5kg on 2027-01-02."),
            ("Open https://example.org/8km", "Open example dot org slash 8km"),
        ]:
            self.assertEqual(delivery(source, 1.)[0], spoken)

    def test_call_questions_and_quoted_hesitations_keep_one_natural_boundary(self):
        from timed_kokoro import delivery
        self.assertEqual(delivery("Is that it...?!", 1.), delivery("Is that it?", 1.))
        self.assertEqual(delivery("When…?", 1.), delivery("When?", 1.))
        self.assertEqual(delivery("“Well…”", 1.)[1:], delivery("Well…", 1.)[1:])
        self.assertEqual(delivery("Try it, e.g., today.", 1.)[0], "Try it, for example, today.")

    def test_call_ranges_and_negative_temperatures_keep_their_meaning(self):
        from timed_kokoro import delivery
        for source, spoken in [
            ("Try 5–10 minutes.", "Try 5 to 10 minutes."),
            ("It's -5°C.", "It's minus 5 degrees Celsius."),
            ("Expect −1 °F!", "Expect minus 1 degree Fahrenheit!"),
            ("About 20.5°C.", "About 20.5 degrees Celsius."),
            ("Use 20–25°C.", "Use 20 to 25 degrees Celsius."),
            ("Pick 2–3.", "Pick 2 to 3."),
            ("Version 1-2-3.", "Version 1-2-3."),
        ]:
            self.assertEqual(delivery(source, 1.)[0], spoken)

    def test_call_phrases_link_lightly_and_hold_for_a_deliberate_pause(self):
        from timed_kokoro import delivery
        _, comma_speed, join = delivery("Try a short walk,", 1.)
        _, _, breath = delivery("Try a short walk.", 1.)
        _, _, hesitation = delivery("Well…", 1.)
        self.assertLess(join, delivery("A short walk;", 1.)[2])
        self.assertLess(join, breath)
        self.assertGreater(hesitation, breath)
        self.assertGreater(comma_speed, 1.)
        self.assertEqual(delivery("Well... maybe—if you want.", 1.)[0], "Well, maybe, if you want.")
        self.assertEqual(delivery("Really?!", 1.)[0], "Really?")
        self.assertEqual(delivery("“Really?”", 1.)[1:], delivery("Really?", 1.)[1:])

    def test_call_join_keeps_last_consonant_and_the_same_phoneme_clock(self):
        wave = np.zeros(9600)
        wave[600:1800] = .12
        wave[2450:2990] = .005  # quiet final release
        self.session.run.return_value = wave, np.array([1, 2, 2, 11])
        speak = self.call_bank()

        def clip(punctuation):
            return speak({"text": "ab" + punctuation, "voice": "af_bella"})

        def samples(row):
            return np.frombuffer(base64.b64decode(row["pcm"]), "<i2")

        continuation, stop = clip(","), clip(".")
        self.assertEqual(continuation["ipa"], stop["ipa"])
        joined, ended = samples(continuation), samples(stop)
        self.assertLess(len(joined), len(ended))
        self.assertTrue(np.array_equal(joined.nonzero()[0], ended.nonzero()[0]))
        self.assertGreater(len(joined) - joined.nonzero()[0][-1], 1200)

    def test_call_voice_level_is_independent_of_pauses_and_preserves_dynamics(self):
        # The same voice followed by two different pauses must have the same
        # level. Keep the relative strength of vowels inside the line too.
        wave = np.zeros(9600, dtype=np.float32)
        wave[600:1200] = .12
        wave[1200:1800] = -.24
        wave[1800:2400] = .48
        wave[2450:2510] = .002  # a quiet release below the trimming threshold
        self.session.run.return_value = wave, np.array([1, 2, 2, 11])
        speak = self.call_bank()
        clips = [speak({"text": "ab" + mark, "voice": "af_bella"}) for mark in (",", ".", "…")]
        samples = [np.frombuffer(base64.b64decode(row["pcm"]), "<i2") for row in clips]
        for data in samples:
            self.assertTrue(np.array_equal(data[:len(samples[0])], samples[0]))
            self.assertAlmostEqual(float(data[1200]) / data[600], -2, places=3)
            self.assertAlmostEqual(float(data[1800]) / data[600], 4, places=3)
            # 480 samples of lead retained before the first voiced sample.
            self.assertGreater(data[480 + 2450 - 600], 0)
        self.assertEqual(clips[0]["ipa"], clips[2]["ipa"])
        self.assertEqual(self.session.run.call_count, 3)

    def test_call_consonant_peaks_keep_pcm_headroom(self):
        wave = np.full(3000, .05, dtype=np.float32)
        wave[1400] = -1.5
        self.session.run.return_value = wave, np.array([1, 1, 2, 1])
        row = self.call_bank()({"text": "ab", "voice": "am_michael"})
        samples = np.frombuffer(base64.b64decode(row["pcm"]), "<i2")
        self.assertAlmostEqual(samples[1400] / 32767, -.96, places=4)
        self.assertAlmostEqual(samples[0] / 32767, .05 * .96 / 1.5, places=4)
        self.assertEqual(len(samples), len(wave))

    def test_call_isolated_noise_in_model_padding_cannot_add_a_false_pause(self):
        wave = np.zeros(24000, dtype=np.float32)
        wave[6000:6200] = .005  # soft onset before the first predicted phoneme
        wave[7200:13800] = .18
        wave[13800:15300] = .005
        noisy = wave.copy()
        noisy[1100:1112] = .007
        noisy[21300:21312] = -.006
        def render(audio):
            return speech.timed_clip(audio, ["s", "a", ","], [12, 8, 8, 8, 4], tail=1440, call=True)
        clean = render(wave)
        self.assertEqual(render(noisy), clean)
        self.assertAlmostEqual(clean["ipa"][0][0], .07)
        # Never erase a short strong peak or a sustained quiet release.
        noisy[1100] = .025
        noisy[21300:21500] = -.005
        longer = render(noisy)
        self.assertGreater(longer["ipa"][0][0], clean["ipa"][0][0])
        self.assertGreater(len(longer["pcm"]), len(clean["pcm"]))

    def test_trim_only_quiet_call_padding_before_a_clear_onset(self):
        wave = np.zeros(12000, dtype=np.float32)
        wave[2400:8900] = .12

        def render(call):
            return speech.timed_clip(wave, ["b", "a"], [8, 4, 4, 4], call=call)

        reference, fast = render(False), render(True)
        quieter = np.frombuffer(base64.b64decode(fast["pcm"]), "<i2")
        self.assertEqual(quieter.nonzero()[0][0], 192)  # eight milliseconds
        self.assertEqual(len(base64.b64decode(reference["pcm"])) // 2 - len(quieter), 288)
        for initial, final in zip(reference["ipa"], fast["ipa"]):
            self.assertEqual(initial[1:], final[1:])
            self.assertAlmostEqual(initial[0] - final[0], 288 / 24000)
        self.assertNotIn("openingSample", reference)
        self.assertLessEqual(abs(fast["openingSample"] - 192), 120)
        # Keep both an isolated quiet plosive and a sustained fricative.
        for edge in [np.array([.0028]), np.full(260, .0009)]:
            wave[1920:1920+len(edge)] = edge
            protected = render(True)
            self.assertEqual(protected["ipa"], reference["ipa"])
            self.assertTrue(np.frombuffer(base64.b64decode(protected["pcm"]), "<i2")[0])
            wave[1920:2400] = 0
        # A soft start needs the full pre-roll, even with a very quiet lead.
        wave[2400:2700] = .004
        self.assertEqual(render(True)["ipa"], reference["ipa"])

    def test_opening_hiss_keeps_its_full_articulation_window(self):
        # A short isolated "Sure, go ahead" failed the local decoder if its
        # fricative began only 8 ms into the packet. Preserve sibilant leads
        # even when a quiet hiss rises sharply above the trim threshold.
        wave = np.zeros(12000)
        wave[2400:8100] = .12
        for phone in ("ʃ", "s", "ʧ"):
            clip = speech.timed_clip(wave, [phone, "a"], [8, 4, 4, 4], call=True)
            self.assertEqual(clip["openingSample"], 480)
            self.assertEqual(np.frombuffer(base64.b64decode(clip["pcm"]), "<i2").nonzero()[0][0], 480)

    def test_opening_marker_rejects_a_click_and_holds_for_sustained_speech(self):
        wave = np.zeros(12000)
        wave[2400:2412] = .12
        clip = speech.timed_clip(wave, ["s", "a"], [8, 4, 4, 4], call=True)
        self.assertNotIn("openingSample", clip)
        wave[3600:7600] = .12
        clip = speech.timed_clip(wave, ["s", "a"], [8, 4, 4, 4], call=True)
        self.assertGreaterEqual(clip["openingSample"], 1200)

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
