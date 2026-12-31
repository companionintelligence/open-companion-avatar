# Private phone calls

Open **/call** on the private host. Choose Jane, Jack, John, Sasha or Mara. Tap **Hands free** to send each question when you pause. Speak over a reply to interrupt. **Ask once** records just one turn and waits for **Send**. Typing works without microphone permission. Use **End call** before putting the phone away. Hiding the page also disconnects it. See the [mobile acceptance test](../check-host-call.mjs) and [session tests](../../apps/web/src/presenter/session.dom.test.ts).

## Install on the host

Use the repository Node version, pnpm, a local Ollama installation, Caddy and Tailscale. Install a local GGUF chat model first. The example uses `gemma4:e4b`. Provision the [pinned Pocket assets](../../docs/NEURAL-WINDOW.md#install-and-verify) once. The [host renderer](call-renderer.mjs) needs working WebGL 2 for the four Gaussian portraits and WebGPU with shader-f16 for Mara. Linux uses Vulkan.

```sh
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
node scripts/pocket-avatar.mjs --vision
node scripts/pocket-avatar.mjs --vision --check
pnpm --filter @ci-avatar/web build
pnpm --filter @ci-avatar/web exec vite build --config vite.presenter.config.ts
ollama show gemma4:e4b
```

Run the following from the repository root in separate terminals. Substitute your machine’s HTTPS DNS name from Tailscale. Use a free HTTPS port. Keep the origin exact, including the port and **no trailing slash**.

```sh
caddy run --config scripts/live-presenter/call.Caddyfile --adapter caddyfile
```

```sh
CALL_ORIGIN=https://your-host.your-tailnet.ts.net:15847 CALL_MODEL=gemma4:e4b node scripts/live-presenter/call-host.mjs
```

```sh
tailscale serve --bg --https=15847 http://127.0.0.1:15857
```

Limit tailnet access to the intended callers before enabling the service. Use Serve with Funnel disabled. Anyone allowed to reach the port can start their own session. There is no additional application login. The [gateway tests](call-host.test.mjs) cover exact Origin and Host checks, socket limits and path restrictions. With another reverse proxy, preserve the original Host and Origin and forward WebSocket upgrades. Keep both listeners on loopback. Do not expose Ollama or any debugging ports.

For a loopback-only test, omit `CALL_ORIGIN` and the Serve command, then open `http://127.0.0.1:15857/call` on the machine. Rebuild the optional presenter entry after each normal SPA build and restart the gateway when changing builds. To stop sharing, run `tailscale serve --https=15847 off` and stop both local processes.

## Verify the conversation

```sh
pnpm test:presenter
pnpm exec vitest run apps/web/src/presenter apps/web/src/neural
node scripts/check-host-call.mjs https://your-host.your-tailnet.ts.net:15847
```

The [acceptance script](../check-host-call.mjs) needs ffmpeg. It uses bundled speech on a simulated phone, blocks model files and outside requests, checks moving pictures and non-silent speech, follows up, interrupts, reconnects and checks microphone release. The reported delay starts when the client sends its question and stops at the first speech packet. It excludes silence detection, audio scheduling, speaker latency and any extra network time on a physical phone.

## Data flow and limits

- The [phone](../../apps/web/src/presenter/PhoneCall.tsx) captures English speech in short turns, plays 24 kHz audio and draws a live JPEG stream. Hands-free mode keeps the microphone open while connected. The [voice gate](../../apps/web/src/presenter/voiceGate.ts) bounds each utterance to 19 seconds. Use headphones if the speaker triggers interruptions.
- An [isolated host page](../../apps/web/src/presenter/HostRenderer.tsx) runs TinyASR, Phonon and the selected Gaussian portrait, or [Pocket Avatar and its voice worker](../../apps/web/src/presenter/hostMara.ts) for Mara. The [gateway](call-host.mjs) allows two simultaneous calls. The [call service](call-session.mjs) checks the model locally before sending the question to loopback Ollama. It keeps up to four exchanges in memory, closes inactive sessions after three minutes and releases the renderer on disconnect. See [interruption and isolation tests](call-session.test.mjs). Do not enable upstream prompt logging if conversations are sensitive.
- The HTTPS connection carries speech, captions and images. A slow link can drop pictures. The normal [neural window](../../docs/NEURAL-WINDOW.md) remains the on-device experience. This private service is separate from the public static build.
