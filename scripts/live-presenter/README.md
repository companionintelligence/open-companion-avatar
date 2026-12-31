# Live presenters in the web app

This optional mode pairs a locally rendered Gaussian avatar with a live portrait stream. The web app owns the microphone, audio timeline and display. A separate, trusted session service owns speech recognition, inference, synthesis and any GPU connection. The [original host](host.mjs) accepts a separately supplied session handler. The static deployment needs no session service.

For a complete host with local speech recognition, Ollama, neural voices and streamed portraits, see [Private phone calls](CALLS.md) and the [mobile acceptance test](../check-host-call.mjs). The rest of this page describes the original presenter integration.

## Connect a private service

1. Run `pnpm --filter @ci-avatar/web build` at the repository root. For the private studio, follow it with `pnpm --filter @ci-avatar/web exec vite build --config vite.presenter.config.ts`. That optional build adds a [separate entry](../../apps/web/src/presenter/main.tsx) with the [room loaded after the voice controls](../../apps/web/src/presenter/Presenter.tsx). Rebuild it after each normal web build.
2. In the same Node process as the service, import `run` from [host.mjs](host.mjs). Attach your session handler to a WebSocket server with the HTTP listener disabled. Pass that server to `run`. The example assumes the service provides the `ws` dependency and its own `serveConversation` handler.
3. Browse to the loopback root and select **Live presenters**, or open `/?presenter=john` on that host. Choose **Compare** to view both renderers. The route and entry point require the host marker. See [main.tsx](../../apps/web/src/main.tsx), [SceneConsole.tsx](../../apps/web/src/SceneConsole.tsx) and [host.test.mjs](host.test.mjs).

```js
import { WebSocketServer } from 'ws'
import { run } from './scripts/live-presenter/host.mjs'

const port = 53859
const host = '127.0.0.1:' + port
const wss = new WebSocketServer({ noServer: true, maxPayload: 1100000 })
wss.on('connection', serveConversation)
const server = run({ host, port, origin: 'http://' + host, wss })
```

Keep the gateway on loopback. It checks Host and Origin for the session upgrade and serves the built web directory only. Browser origin checks do not authenticate other local processes. Use a single-user machine. Sign-in, account checks and key revocation belong in the trusted backend. Never put credentials or visitor recordings in the web directory. [Host tests](host.test.mjs) cover file boundaries and upgrade rejection.

## Optional native renderer transport

The [native relay and adaptive controller](transport/README.md) let a private FlashHead worker send either H.264 or JPEG. The host decodes H.264 on the CPU and forwards the same JPEG messages the browser already handles. Calibrate during renderer setup and choose the codec before each reply. Start audio independently. If the relay is slow or unavailable, use direct JPEG on the next turn. Keep the [local Gaussian head](../gsplat/FIT-JOHN.md) active when video misses its deadline.

For a startup test, measure launch to usable controls separately from the end of a spoken question to the first audible reply. Document whether the browser, speech workers, renderer and language model were already running. A new client session alone cannot establish the time to load the model. Measure the first displayed picture against playback time as well as the arrival time at the bridge.

Measure a fresh browser separately with `PORT=5173 node apps/web/qa/portrait-start.mjs`.
This opt-in check launches a new Chromium for each portrait, blocks outside requests
and writes, verifies both asset hashes and waits for the room download. It measures the
animation frame after the first large Gaussian draw. The default two-second budget
includes browser startup. This measures neither a headset display nor speech.

## Prepare the hosted model during launch

A cold 35B worker took 24.3 seconds just to load in one trial. Background model
and public-guide preparation each allow 45 seconds. They are alternative requests.
Never await either on the microphone, renderer or first-turn path. A preparation
deadline is independent of the live response budget.

After a visitor has opted into a hosted session, the trusted gateway can start [model preparation](prepare-model.mjs) alongside speech recognition and synthesis. Create one function per authenticated grant. The callback owns the HTTPS origin, the inference-only credential, the fixed pool path and the abort signal. Bind the allowed worker names and requested context to server settings. Keep all of them out of the browser.

```js
import { createModelPreparation } from './prepare-model.mjs'

const prepare = createModelPreparation({
  model: config.canonicalModel,
  requested: config.contextTierModel,
  nodes: config.allowedWorkerNames,
  postGenerate: (body, signal) => pool.post('/api/inference/pool/api/generate', body, { signal }),
})
// Run during the transition into hosted mode. Do not hold the microphone open for it.
void prepare().then((verified) => reportPreparation(verified))
```

The callback returns a Fetch Response. It must reject redirects, authenticate to the configured Hub and enforce the same placement policy as real turns. The preparation request carries only the model name and a nonstreaming flag. It cannot add a conversation turn. Simultaneous starts share the same request. A successful result requires the local pool headers, an empty response and a load acknowledgement. Handle the real conversation independently and verify the worker for every request. A successful preload can mean the model was already resident. For a cold measurement, independently verify the model was absent before launch and include the load interval in the launch clock.

Run `node --test scripts/live-presenter/prepare-model.test.mjs` from the repository root to check concurrency, failure handling and invalid placement.

## Dedicated inference on a private host

The host defaults to the Hub pool. For a service that already owns a dedicated worker, set `inference: 'dedicated'` in the options passed to `run` and confirm `via: 'dedicated'` in the intro. The host declares this choice in the loopback page. Keep credentials in the service. The app rejects a mismatched or repeated intro before accepting another question. A dedicated session does not provide a Hub grant. See the [host tests](host.test.mjs) and [session tests](../../apps/web/src/presenter/session.dom.test.ts).

Before admitting callers, the service should verify the intended model and device and check that speech recognition and synthesis are responsive. Start speech preparation in parallel with the app. Keep any synthetic readiness exchange separate from visitor history. If a resident worker is unavailable, fail the connection and let the user reconnect. The [presenter](../../apps/web/src/presenter/Presenter.tsx) loads the room separately so the audio controls can initialize first.

## Speech recognition

The [host tests](host.test.mjs) cover the two speech notices. The default is `recognition: 'local'`. For a private service that transcribes on another machine, explicitly set `recognition: 'private-worker'` in `run` and confirm the [microphone notice](../../apps/web/src/presenter/Presenter.tsx) before use. The marker describes the service. It cannot configure where a recording goes or grant microphone access.

## Session protocol

The [client](../../apps/web/src/presenter/session.ts) opens one same-origin WebSocket at `/session`. Messages are JSON except for the visitor's PCM. See the [session tests](../../apps/web/src/presenter/session.dom.test.ts) for simulated exchanges.

| Sender | Operation | Required fields or behavior |
| --- | --- | --- |
| App | `op: boot` | `name` is john, jane, jack or sasha. A random private run ID, `flash: true` and `progressive: true` request optional video. |
| Service | `event: intro` and `event: ready` | Confirm the configured `via` route (default `pool`) and return a per-turn `id`. Set `renderer: gaussian` while the worker is unavailable. Either event can arrive first. |
| App | Send question | One binary message of signed 16-bit mono PCM at 16 kHz. For later questions, the app sends `op: next` as listening starts and waits for a fresh ready ID and Send before forwarding PCM. Discard keeps the reservation empty for the next attempt. |
| Service | `heard`, `speech`, `spoken` | Transcribed text, then sequential phrases with `seq`, sample `offset`, `rate: 24000`, `text`, base64 `pcm` and [timings](../live-stories/timedSpeech.mjs). Finish with `spoken`. |
| Service | Optional `idle` | After `ready`, send the current turn ID, `seq: 0`, `pts_ms: 0` and a base64 JPEG from silent inference. Extra idle frames are ignored. |
| Service | Optional `frame` and `end` | Use the current `id`. Supply sequential base64 JPEGs at 25 fps with `pts_ms = seq * 40`, an optional normalized mouth aperture and an end frame count. Finish the stream even if the client stops displaying it. |
| Either | End session | Send `failure` on service errors. On disconnect, cancel outstanding work and release session resources. |

**Ask a question** opens the microphone for one manual turn. **Hands free** is opt-in. It keeps the microphone open during replies and sends detected speech automatically after 440 ms of quiet. **Stop reply** cancels playback, and **Interrupt and ask** lets the visitor record a follow-up without reloading. The [voice gate tests](../../apps/web/src/presenter/voiceGate.node.test.ts) exercise local speech detection. The 19-second limit drops an unfinished recording.

A service that implements interruption can advertise `canInterrupt: true` in the intro. The app sends `op: interrupt` with the turn ID and the number of played samples in `heardSamples` at 24 kHz. Stop that turn, acknowledge it with `event: interrupted` and the same ID, then honor a fresh reservation. The [interruption helper](interrupt.mjs) retains only completed phrases the visitor heard and marks the reply interrupted. For older services the player cancels local playback and drains the old stream before sending another turn. See the [protocol tests](interrupt.test.mjs). The [session tests](../../apps/web/src/presenter/session.dom.test.ts) cover late permissions, timeout, disposal, malformed speech and follow-up turns.

## Startup and playback

The [presenter](../../apps/web/src/presenter/Presenter.tsx) labels the cached silent image **FlashHead · Idle portrait** while ready, listening or awaiting a reply. It uses a separate canvas and sets `data-idle="true"` while that portrait is on screen. Only live speech frames set `data-renderer="both"`. Missing or unusable idle artwork leaves the local renderer available. The [session tests](../../apps/web/src/presenter/session.dom.test.ts) verify one decode across turns, stale packets, the distinct live canvas and audio fallback.

### Starting speech before video

Open `/?presenter=john&latency=voice` on the loopback studio host. The presenter preserves this choice when switching actors. This option only controls media scheduling. The host continues to choose the inference route. The default link keeps the original picture-first behavior.

In this mode, the first synthesized phrase starts on the local Gaussian face with a 25 ms scheduling lead when video is unavailable. A ready pair of frames can still open on frame zero. The player uses the actual audio time to join a late stream. An early switch needs 12 buffered pictures, or 10 when a third block is arriving. The last few frames of an otherwise late clip cannot replace the local face. A switch can still be visible. Measure late joins separately from first-frame delivery and count skipped middle frames independently.

For a trusted speech service, [prepare-guide.mjs](prepare-guide.mjs) provides an optional alternative to promptless model preparation. Supply fixed public instructions, a verified node list, and an authenticated no-redirect function for the pool chat endpoint. Create a separate instance for each grant and guide. Run it in parallel with speech setup. This costs a system-only request with a one-token budget. It never sees a visitor question or retains a generated answer. A positive result confirms the pool receipt for that request only. Verify every real turn independently.

The live speech adapter can pass a fourth argument of `true` to [partition](../live-stories/turn.mjs) for early speech at a natural break in a long opening. Enable the same rule at both synthesis and verification. Keep the default for previous workers. Never insert an acknowledgement to satisfy a timing target.

### Picture-first playback

When the service offers video, the presenter waits for three consecutive decoded images starting with frame zero. It draws the first image and reveals the canvas during Thinking, before scheduling the audio. The usual lead is 45 ms. If more speech is expected and the first phrase is too short to supply two 16-frame blocks plus four frames of lookahead, the lead is 150 ms. The [session tests](../../apps/web/src/presenter/session.dom.test.ts) cover delayed images, gapless scheduling and stopping during this interval.

The player waits up to 850 ms from the first audio packet for a live opening. A partially decoded burst can get another 200 ms. Both waits share a 1,600 ms deadline from Send. When speech arrives within 1,400 ms, the player gives the renderer up to 230 ms more to finish its first block. Reported audio output latency above 25 ms consumes that extra budget. Hands-free playback counts the preceding 440 ms pause against both deadlines.

Three contiguous pictures normally start playback. Two suffice in the last 150 ms or at timeout. A single JPEG can only start video if it comprises the entire completed clip. The player paints frame zero and exposes the canvas before scheduling speech with a minimum 45 ms lead. A shorter opening phrase can use up to 150 ms of lead if the next phrase is pending and time permits. Gaussian-only turns and empty video streams skip the wait. Overdue audio can start immediately on the local head. Actual reply timing also depends on recognition, inference, synthesis, network and audio output.

An overdue stream can join the current speech timestamp after twelve contiguous frames of lead, or sooner if fully decoded. On starvation, the local renderer takes over for at least six frames. Video can rejoin the same answer with twelve contiguous frames buffered. If the first stall lasts at least 480 ms, eight frames suffice. A repeat stall restores the twelve-frame threshold. Fully decoded streams need only eight remaining frames after a stall. The player retires obsolete decodes and keeps audio running. A last frame that overlaps speech by only a few samples can finish displaying after audio stops. This grace period covers at most two outstanding images and ends within 80 ms on the playback clock. The [canvas](../../apps/web/src/presenter/presenter.css) can shrink to fit a narrow display and avoids upscaling the source on wide displays. See [turn tests](../../apps/web/src/presenter/turn.node.test.ts) and [session tests](../../apps/web/src/presenter/session.dom.test.ts).

If the last video packets are late, the [session](../../apps/web/src/presenter/session.ts) returns to Ready on the first paint at least 80 ms after speech ends. You can record a follow-up while the client counts the remaining images without decoding them. The app waits for the old stream’s end and matching frame count before requesting a new turn ID. A missing end still triggers the transport timeout. The [session tests](../../apps/web/src/presenter/session.dom.test.ts) cover these cases during listening, sending and discard.

At 25 fps each source image spans 40 ms. A foreground video turn checks the audio clock after 20 ms if the expected animation callback has not arrived. Hidden tabs and Gaussian-only turns use ordinary animation callbacks. The [session tests](../../apps/web/src/presenter/session.dom.test.ts) simulate a 64 ms callback interval. A blocked main thread can still delay both timers and drawing. When mouth landmarks are available, the player can adjust the transition to the next frame by up to 8 ms. It advances in order through brief delays. A late stream joins at the current audio time, and a long pause can still require a seek. The [cadence tests](../../apps/web/src/presenter/turn.node.test.ts) cover 50, 60, 72, 90 and 120 Hz presentation, delayed paints, unavailable images and a resumed tab.

For an optional close-up test, open `/?presenter=john&enhance=1`. The [detail shader](../../apps/web/src/presenter/johnEnhancer.ts) displays an enhanced version of the original image on compatible WebGL2 clients. Compare the same source frames with the option disabled. Check eye contrast and frame-to-frame stability during motion. See [enhancer tests](../../apps/web/src/presenter/johnEnhancer.dom.test.ts).

For capture QA compare the source sequence, actual canvas draws and decoded video separately. Check that the first draw has source index zero. Compare both the draw and the first visible canvas with the first scheduled audio start on the same AudioContext clock. Separately locate the audible onset in the recording. A recorder can sample the same display refresh twice even if the app submitted every image. Label any replay assembled from the native stream separately from screen footage.

Run the checks from the repository root.

```sh
node --test scripts/live-presenter/host.test.mjs scripts/live-presenter/interrupt.test.mjs
pnpm exec vitest run --maxWorkers=1 apps/web/src/presenter apps/web/src/duet/audio.node.test.ts apps/web/src/SceneConsole.dom.test.tsx
pnpm --filter @ci-avatar/web build
```

For performance runs report launch to controls, microphone readiness, last visitor audio to first audible answer, and first live image separately. Record which models and network sessions were resident. A WebSocket event alone cannot establish when speech was audible.

### Verifying the June room before the first voice turn

The [room guide](home-guide.mjs) contains public facts and a fictional design decision. The sofa, table, lamp and chair are simulator props. Append the host's existing care instructions to the same public guide for preparation and for each turn. Keep account data, personal records and dialogue out of this preparation.

Create one [gate](guide-gate.mjs) for each signed-in presenter connection. Instantiate [createGuidePreparation](prepare-guide.mjs) with the authorized pool client, configured model and allowed workers. Call `gate.start(prepare)` in parallel with local speech startup. Await `gate.ready(signal)` before forwarding microphone data. On failure, keep the recording local, discard it and let the visitor retry. Call `gate.clear()` when the connection ends. Bind a new gate if the account, guide, model or target changes.

A successful probe validates only the system request. Check every subsequent response's worker, model, request ID and completion independently. The probe can overlap a question when the model is resident. Time spent loading an absent model still counts toward a fully cold launch.
