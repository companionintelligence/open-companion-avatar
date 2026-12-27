# Measure June's first useful answer

27 December 2026 · [Interaction matrix](README.md) · [Speech setup](../../scripts/rooms/SPEECH-POOL.md)

The two-second target applies to two different clocks. A fresh visit ends when the scene, avatar and input are usable. A voice turn runs from the visitor’s last voiced sample to the first audible sample of the answer. Record the initial AI introduction separately and include its duration in the first answer. A network response, stage animation or announcement alone does not close the second clock.

## Focused measurements

| Boundary | Result | Conditions |
| --- | --- | --- |
| Local recognition alone | One startup exceeded 12 s. One warm turn took 2,674 ms after speech. | Contended desktop. A 1,524 ms earlier outlier included just 148 ms of reported server compute. Queueing and transport matter too. |
| Paired recognition, fresh processes | 4/4 transcripts matched, 185–637 ms after speech. | Process launch overlapped the real-time replay. One winning decoder needed 2,331 ms to initialize. |
| Paired recognition, workers already running | 8/8 matched, 484–881 ms after speech. | Same four clips repeated. This is a small regression fixture, insufficient to estimate word error across speakers. |
| Single timed speech process | 10/10 under 2 s, 1,203–1,435 ms | Process launch to validated 24 kHz PCM, local model files cached. No browser, model prompt or playback. |
| Initial two-worker setup | 9/10 under 2 s, maximum 2,130 ms | Four threads and a 75 ms backup delay. |
| Revised pair | 10/10 under 2 s, 1,546–1,944 ms | Six threads each, 340 ms delay. New Node process, both Python processes and private socket per phrase. |
| Revised pair, separate model copy | 10/10 under 2 s, 1,681–1,931 ms | Same setup. Linux received a file-specific cache discard request for this test copy before each start. Other caches remained intact. |
| Existing and candidate resident pairs | 14/14 identical phoneme sequences. Maximum audio length difference 24 ms. | Same phrases, voice and speed in alternating calls. Slowest observed synthesis fell from 966 ms to 438 ms. |
| Dedicated Qwen4 worker cold load | 33 s for the latest recorded service load | Historical service log. The live run used an already resident model. No GPU eviction or host reboot was performed. |

The [replay harness](../../scripts/live-stories/replayRecognition.mjs) measures release, pacing drift and transcript time. It sends one complete utterance to a local decoder. Only pass a backup authorized for that audio. It receives the same utterance after 100 ms or on failure. The browser microphone still uses Web Speech and does not send raw recordings to this harness. A final browser result restarts listening after the end event, preserving interim continuations. The tests exercise event order, cancellation and backoff. Browser vendor and device latency need separate measurements.

## Production browser recordings

Three four-turn visits to the restricted website used the same four recorded questions in two orders. The browser received actual transcripts in its composer. The dedicated Qwen4 service completed 12 matching chat requests. The test used warm inference and a signed-in browser. It does not measure sign-in, a device speaker or the native microphone. The spoken AI disclosure is intact.

| Time from the last voiced sample | Under 2 s | Median | Maximum |
| --- | --- | --- | --- |
| Final transcript | 12/12 | 210 ms | 844 ms |
| Any response audio, including the introduction | 12/12 | 1,122 ms | 1,961 ms |
| First answer in a visit | 0/3 | 2,055 ms | 2,726 ms |
| Follow-up answer | 9/9 | 1,141 ms | 1,961 ms |

The first answers missed by 726, 7 and 55 ms. On those turns the introduction and gap together lasted 1,623–1,633 ms. Using the first sound as the only success criterion would conceal all three misses. These figures come from aligning the visitor and answer waveforms with captured app audio. The backup decoder supplied three transcripts. Across these small groups nearest-rank p95 equals the maximum.

## Cold browser rendering

The explicit Bay 07 hosted entrance can begin low-priority requests for June, her animation set and the room before module evaluation. Other scenes, low-data connections and devices reporting at most 2 GiB of memory skip the hints. Only static assets are eligible.

A first test under variable contention found earlier file delivery but worse median input readiness, 3,606 to 4,591 ms. A second test alternated four matched pairs of fresh Chromium profiles against the same local build, once other recordings had stopped. Ordinary assets had 90 ms simulated delay and the three scene files had 230 ms. The page made one request per file. A WebGL fence identified the first completed frame containing both room and avatar. Median navigation to that frame fell from 2,219 to 1,674 ms. Each pair improved by 237–927 ms. All four hinted visits met two seconds **from navigation**, and only one met it if browser launch was included. This is a local guest rendering test. Recheck on target devices and slow networks.

## Next experiments

1. Run fresh profiles with one renderer active. Measure model and room download, mesh decode, shader compilation, first completed GPU frame and enabled input. Compare against a matched control before shipping a load hint.
2. Keep one isolated inference slot ready through deploys and monitor residency. Record any route or model miss. Label a resident slot as warm even if the client is new. Test a truly unloaded model on an isolated host with enough spare memory.
3. Keep the introduction audible. Test an explicit user-initiated spoken welcome before the visitor asks a question. Handle interrupted playback by repeating an unfinished introduction. Track time to conversation-ready as well as the first content sample.
4. Repeat across short questions, long pauses, different speakers, noisy rooms, interruptions and native microphones. Retain unsuccessful turns in the denominator. Require zero misses per declared cohort, alongside median, p95 and maximum at the [release gate](README.md#verification-before-a-live-rollout).
