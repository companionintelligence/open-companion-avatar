# A Day Together

The [browser walkthrough test](../apps/web/qa/day.mjs) covers a standalone WebGL tour. It starts at home, walks past a table, enters Bay 07 and switches to a phone layout. The last completed Bay 07 answer stays in memory for the final card. This is a layout change in one browser. No data moves between devices.

## Run the scripted tour

From the repository root, with workspace dependencies installed, run

```sh
pnpm --dir apps/web exec vite build --config vite.day.config.ts --outDir /tmp/avatar-day
python3 -m http.server 56173 --bind 127.0.0.1 --directory /tmp/avatar-day
```

Use a fresh output directory. Open [the tour](http://127.0.0.1:56173/day.html) and choose **Start the day**. Use the square control to interrupt and rewind the current chapter. **Save place** opts into a chapter bookmark on this browser origin. **Clear saved chapter** deletes it. Stop the server with Control-C.

## Verify

Run these commands in another terminal while the loopback server is active and Playwright Chromium is installed.

```sh
pnpm exec vitest run apps/web/src/day
pnpm --dir apps/web exec node qa/day.mjs 56173
```

- [Story tests](../apps/web/src/day/story.node.test.ts) check a 30 cm radius along the authored path, silent audio gaps, caption progress, bookmark validation and local replay file restrictions. The four simulated Scan labels have hand-placed geometry. This example does not measure a room or replan around new objects.
- [Performance test](../apps/web/src/day/performance.node.test.ts) isolates the shared rig’s listening gaze, brow, nod and speaking mouth on a synthetic skeleton. Mouth shapes in the tour use audio energy and estimated vowels. Exact phoneme timing requires aligned speech.
- [Browser test](../apps/web/qa/day.mjs) checks Web Audio pause, offset resume, interrupt, rewind, local save and clear, in-session recall, portrait layout, replay and request isolation. The private capture, microphone, inference, Companion Memory and physical headset testing are outside the scripted suite.

## Optional local replay

The local-only `?replay` path expects a separately prepared, verified Jane recording from Qwen4 on beta-max via Hub. Place `replay/session.json` beside the standalone build with `actor`, `route` and four `turns`. Each turn contains `question`, `reply`, measured `gapMs`, and local WAV or MP3 basenames in `questionAudio` and `answerAudio`. Keep those files outside source control and deployment directories. The [loader](../apps/web/src/day/main.ts) checks the supplied metadata and uses the [turn parser](../apps/web/src/day/story.ts). The player cannot authenticate the original recording or establish live latency. Use the original capture and routing evidence for that.

See [third-party terms](../NOTICE.md) for assets.
