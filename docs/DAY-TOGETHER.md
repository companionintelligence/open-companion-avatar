# June Comes Home

The [browser walkthrough test](../apps/web/qa/day.mjs) covers a standalone WebGL tour. It starts at home, walks past a table, enters Bay 07 and switches to a phone layout. The last completed Bay 07 answer stays in memory for the final card. This is a layout change in one browser. No data moves between devices.

## Local release rehearsal

With workspace dependencies and Playwright Chromium installed, run this from the repository root.

```sh
pnpm release:check:home
```

The check runs the scene and presenter tests with one worker, exercises the private host protocol, builds the standalone experience, then opens one browser at a time for the scripted tour and a simulated conversation. It exits with a nonzero status if a step fails. It uses no API key, online inference, paid workflow, physical microphone or deployment.

The [rehearsal runner](../apps/web/qa/home-check.mjs) uses a new private temporary directory each time. It verifies the asset list and checks the output for credentials before opening a loopback port. The only audio assets served are the four stock tour clips. The live-mode fixture uses synthetic audio and a mock socket. The runner skips existing builds and local replay directories, closes the servers and removes the test build on completion or test failure.

| Command from the repository root | Purpose |
| --- | --- |
| `pnpm release:check:home` | Run the full local June rehearsal. |
| `pnpm --filter @ci-avatar/web test:home` | Build and run the two browser checks only. |
| `pnpm --filter @ci-avatar/web build:home` | Keep a verified standalone build and print its directory for manual testing. |

## Run the scripted tour

Run the build-only command above. Substitute its printed directory for the path below.

```sh
DAY_DIR="/path/to/new/june-home-directory"
python3 -m http.server 56173 --bind 127.0.0.1 --directory "$DAY_DIR"
```

Open [the tour](http://127.0.0.1:56173/day.html) and choose **Start the day**. Use the square control to interrupt and rewind the current chapter. **Save place** opts into a chapter bookmark on this browser origin. **Clear saved chapter** deletes it. Stop the server with Control-C. Keep personal replay files outside this directory.

## Talk to June through the private Hub

The live mode uses a separate, authenticated [presenter service](../scripts/live-presenter/README.md). Its loopback host serves the page and opens the [session protocol](../scripts/live-presenter/README.md#session-protocol) over the same origin. The static server above serves the scripted tour only. Opening a page never grants Hub access or starts the microphone.

1. Build into a fresh private directory as above. For the private host, copy `day.html` to `index.html` in that directory. Include the generated assets and `story-mic.js` and exclude recordings and credentials.
2. Configure the authenticated presenter host with `inference: 'pool'`, `recognition: 'private-worker'` and that private directory. Bind it to `127.0.0.1`. Use the June guide and the Jane speech profile for Heart’s voice. Configure the service to return speech only. The original protocol calls its local fallback `gaussian`. June actually uses the bundled Rocketbox F07 rig with streamed mouth shapes. The app does not substitute a separate video portrait.
3. For a Qwen4 test, bind the service to the intended Hub account on beta-max. Check the service’s model, serving node, backend and unique request identifier for every reply. The browser cannot verify the host’s routing from its Ready label. No API key belongs in the browser, tour assets, URL or logs.
4. On the same machine, open the host root with `/?live=home`. For example, [open the private studio](http://127.0.0.1:53859/?live=home) if the host is running on port 53859. This entry requires the private host markers. It rejects a replay request, a dedicated route and a plain static host.
5. After testing, close the session and revoke any temporary inference grant through its owner.

### Conversation and controls

Choose **Ask a question**, approve microphone access in the browser, speak and choose **Send question**. Send before 19 seconds. **Discard** drops unsent speech. On Send, 16 kHz mono audio goes to the private speech service and the Hub receives the recognized text. The service streams 24 kHz audio and mouth timings back. The rig follows the actual playback clock. **Pause** suspends the reply and animation, **Resume** continues it and **Interrupt** cancels the reply. Escape also cancels the current operation. A failed connection or stalled turn can time out after 30 seconds. **Reconnect** reloads the page with a fresh session.

The first question opens Home. After each completed reply, asking again moves to Walk, Bay 07 and finally Mobile. A chapter button lets you select a location before asking. Questions are freeform. The last complete Bay 07 answer is shown on the simulated phone. The optional browser bookmark holds only the chapter number. No personal Memory records are retrieved or stored. The app uses four simulated room labels and authored positions, with no camera or room scan permission.

| Spoken command | Virtual effect |
| --- | --- |
| “Walk around the coffee table” | Follow the authored path, then face the visitor. |
| “Show me the tape drives” | Enter Bay 07 and point toward the reels. |
| “Pause the tape drive” or “Start the tape drive” | Change reel motion in Bay 07 only. The onscreen control does the same thing. |

These cues use exact recognized commands. Model-generated text never actuates a prop. The movements affect the local simulation only.

### Headset and mobile simulation

**Enter XR** appears on hosts with immersive VR support. Allow the browser to enter a floor-relative session. The title and captions are rendered in the room. Select once to ask, again to send, or during a response to interrupt. Squeeze discards a question or pauses and resumes an answer. The headset’s exit control returns to the window. For simulator testing, start a WebXR runtime with a floor-level reference space before loading the private host, set the simulated eyes around 1.6 m above the floor and verify both eyes receive distinct poses. Use a second portrait browser run for mobile. These views do not certify native mobile or headset operation.

## Run individual checks

Set `DAY_DIR` to the same build directory in another terminal while the loopback server is active.

```sh
pnpm exec vitest run apps/web/src/day
pnpm --dir apps/web exec node qa/day.mjs 56173
pnpm --dir apps/web exec node qa/day-live.mjs "$DAY_DIR"
```

- [Story tests](../apps/web/src/day/story.node.test.ts) check a 30 cm radius along the authored path, silent audio gaps, caption progress, bookmark validation and local replay file restrictions. The four simulated Scan labels have hand-placed geometry. This example does not measure a room or replan around new objects.
- [Performance test](../apps/web/src/day/performance.node.test.ts) isolates the shared rig’s listening gaze, brow, nod and speaking mouth on a synthetic skeleton. Replay mouth shapes use audio energy and estimated vowels. In live mode the app maps the speech service’s timed visemes directly to the performer.
- [Browser test](../apps/web/qa/day.mjs) checks Web Audio pause, offset resume, interrupt, rewind, local save and clear, in-session recall, portrait layout, replay and request isolation. The private capture, microphone, inference, Companion Memory and physical headset testing are outside the scripted suite.

- [Live cue tests](../apps/web/src/day/cues.node.test.ts) cover mouth timing, malformed data, scope and accidental commands. The [offline live-mode test](../apps/web/qa/day-live.mjs) supplies a synthetic microphone and silent reply packets. It checks the privacy guard, manual send, discard, pause, interruption, resumption, tape control and quote recall without opening a real inference session.

Measure `main[data-phase=Ready]` separately from `main[data-stage=ready]`. Voice setup and 3D uploads run concurrently. For actual voice timing, measure the last voiced input sample to the first audible output. Keep a resident model, newly started speech workers and a fully unloaded service in separate measurements. A scripted or simulated transport check cannot establish live latency.

## Optional local replay

The local-only `?replay` path expects a separately prepared, verified Jane recording from Qwen4 on beta-max via Hub. Place `replay/session.json` beside the standalone build with `actor`, `route` and four `turns`. Each turn contains `question`, `reply`, measured `gapMs`, and local WAV or MP3 basenames in `questionAudio` and `answerAudio`. Keep those files outside source control and deployment directories. The [loader](../apps/web/src/day/main.ts) checks the supplied metadata and uses the [turn parser](../apps/web/src/day/story.ts). The player cannot authenticate the original recording or establish live latency. Use the original capture and routing evidence for that.

See [third-party terms](../NOTICE.md) for assets.
