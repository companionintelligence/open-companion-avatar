# Neural window

Open **Gallery → People → Neural window** in the web app. In Companion Hub, open a running first-party Avatar installation and choose **Open neural window**. The direct route on the installed Avatar origin is `/?mini=neural`. Older Marketplace images need an updated Avatar build. A phone may use a tab instead of a separate window.

[Gallery story](../packages/core/src/components/gallery/Gallery.stories.tsx) · [Hub action tests](https://github.com/companionintelligence/Companion-Hub/blob/dev/packages/frontend/src/modules/app/containers/app-actions/app-actions.test.tsx) · [Browser acceptance test](../scripts/check-neural-window.mjs)

To use a stronger graphics chip, choose **Portraits → Find a render host** and select a FlashHead portrait. The Gaussian face speaks while the host gets ready. FlashHead takes over automatically when its pictures match the sound. Your host receives the synthesized voice. [Setup and timing](NEURAL-PLUGINS.md#how-a-line-plays) · [Switching tests](../apps/web/src/neural/hosted.dom.test.ts)

To keep inference and rendering on a separate private machine, use [Private phone calls](../scripts/live-presenter/CALLS.md). The [phone test](../scripts/check-host-call.mjs) runs with model downloads blocked.

## Try a conversation

1. Select the name below the portrait. Try Jane, Jack, John or Sasha. Enable **Use neural voices** to hear a different local Phonon voice for each. For Pocket Avatar, choose **Load Mara**.
2. Choose **Read aloud** to perform a line exactly as written. Choose **Local chat** to load a model that answers back. The microphone button opens a separate consent dialog. Record a short question, correct the draft and send it.
3. Choose **Camera** and take a photo. The camera shuts off before review. Retake the photo, ask about it once, or confirm permission and animate a single face. An animated portrait uses a supplied voice. This does not clone the subject’s voice.
4. In **About this window** choose **Clear chat and unload AI**, or switch portraits. Close the window to end the session. Model downloads may remain in browser storage.

The [browser test](../scripts/check-neural-window.mjs) exercises these controls with synthetic inputs. [Session tests](../apps/web/src/neural/pocket.node.test.ts) check history limits, one-frame delivery, cancellation and concurrent use. [Camera tests](../apps/web/src/neural/camera.dom.test.ts) cover track disposal and permission races.

### Start talking before an answer is complete

On a compatible installation, choose **Server → Use server chat** and send a question. The header changes to **Server chat**. Ask for a hiking group name, then ask the presenter to invite a new member using that name. Use **Stop** to interrupt the answer. Switching modes or portraits clears the server conversation in this window.

The [speech queue](../apps/web/src/neural/replySpeech.ts) starts with the first speakable phrase, using a word break for a long opening. It prepares at most one extra Phonon clip during playback. The rest of the text is grouped into longer clips to reduce switches between the local face and FlashHead. A short reply can finish generating before speech starts. Photo answers wait for confirmation that the local model used the frame.

[Streaming tests](../apps/web/src/neural/replySpeech.dom.test.ts) · [Server session tests](../packages/core/src/services/llm/models/portraitChat.node.test.ts) · [Optional Hub connection checks](../apps/proxy/SELECTIVE-VOICE.md)

### Review a price before Sasha says it

In English **Server chat**, try “Write a short invitation for beginners.” If the model adds an unsupported free first session, the [offer check](../packages/core/src/services/llm/models/portraitOffers.ts) keeps the complete invitation before that claim. If no usable copy remains, the presenter asks what terms to use. The same checked reply supplies captions, speech and history for the next turn. Marketing copy can wait for a sentence boundary while ordinary replies still start from a clause.

To include a confirmed price, send “Tickets cost $5 each. Repeat this exact sentence.” To reuse it on the next turn, say “Keep the same approved sentence.” The check compares the whole statement, including the unit. A question about a possible price and an earlier model suggestion cannot authorize that price. Check dictation before sending.

This check covers common English price and promotion wording. It cannot verify a business’s actual terms or every product claim. Review the copy before publishing it. Read aloud still performs the line you enter. See [fragmented reply tests](../packages/core/src/services/llm/models/portraitOffers.node.test.ts) and the [browser check for captions, synthesis and history](../scripts/check-neural-server.mjs).

## What runs where

| Function | Choice and cost | Reason |
| --- | --- | --- |
| Default presenter | [gsplat-talkinghead](https://github.com/NavodPeiris/gsplat-talkinghead), about 1.6 MB per head | The [existing rig](GSPLAT-ASSETS.md) runs in WebGL 2 and already handles gaze, blinks and phoneme timing. It can start before any AI download. |
| Photo animation | [Pocket Avatar 1.5.1](https://github.com/kerpopule/pocket-avatar/tree/eed577803b3554be3f8d7b0669394bf0a89e678d), roughly 100 MB for Mara and 135 MB more for a first custom photo | The reader encodes identity from one image. A small painter generates the animated view locally. It is a portrait renderer, with no 3D body for walkable scenes. |
| Speech | Installed local English voices, optional [Phonon](../apps/web/src/ensemble/voices.ts) around 70 MB, or Pocket speech around 33 MB | Gaussian portraits can run without WebGPU. Pocket handles its own audio and lip motion. If the browser lacks a local English voice, the window offers neural speech and silent captions. |
| Dictation | [TinyASR](https://github.com/kerpopule/pocket-avatar/blob/eed577803b3554be3f8d7b0669394bf0a89e678d/src/speech/ears.ts) and Silero, roughly 34 MB | One microphone-only recording, up to 15 seconds, decoded at 16 kHz and transcribed in a worker. The user can edit the result before sending it. |
| Vision and replies | [LFM2.5-VL-450M](https://huggingface.co/onnx-community/LFM2.5-VL-450M-ONNX), about 320 MB | Both renderers share the same local language and vision model. It needs WebGPU with shader-f16, browser storage and around 2 GB of free memory. Check its answers. |

See the [upstream architecture and size estimates](https://github.com/kerpopule/pocket-avatar/blob/eed577803b3554be3f8d7b0669394bf0a89e678d/README.md), [integration tests](../scripts/check-neural-window.mjs) and [verified file manifest](../scripts/pocket-avatar.mjs). Download estimates are incremental and vary with cached files.

```mermaid
flowchart TD
  H[Hub app action] -->|Installed origin only| W[Neural window]
  G[Avatar gallery] --> W
  W -->|Camera button| P[Preview]
  P -->|Take photo and stop camera| F[Review a single frame]
  F -->|Consent to animate| A[Pocket Avatar]
  F -->|Ask about photo| B[On-device LFM]
  W -->|Record with permission| M[TinyASR]
  M --> D[Editable draft]
  W --> D
  D -->|Local chat| B
  D -->|Read aloud| L[Line to perform]
  D -->|Server chat after confirmation| C[Installed chat proxy]
  C -->|Visible phrases| L
  B --> L
  L --> A
  L --> S[Gaussian head and local voice]
```

### Privacy and limits

- Hub passes the installed origin and fixed route. The camera belongs to the top-level Avatar page. No Hub session, provider credential or camera stream crosses the window boundary. The native shell opens the system browser.
- The preview and microphone are separate. A camera answer uses a single bitmap at most 384 pixels on the long edge. The renderer can use a larger portrait. The [vision client](../apps/web/src/neural/pocket.ts) keeps four text exchanges in RAM and excludes photo questions and answers from that history. If Pocket skips a frame, the UI asks for a different question.
- Read aloud and Local chat start without the main chat provider or telemetry. Models and code come from the installation. A failed local load shows an error. There is no remote AI fallback. Use HTTPS or loopback for camera and WebGPU. A plain HTTP LAN address may show the portrait while blocking capture.
- Opening **Server** checks the installation configuration. The [server client](../packages/core/src/services/llm/models/portraitChat.ts) requires a secure browser context and the same-origin proxy at `/api/chat`. The public June page, native consent flow and demo-only or unverified configurations are excluded. After confirmation, the proxy and its provider receive each sent message, the assistant instructions and up to four completed exchanges from this conversation. A local draft is cleared on entry. The chat proxy receives no photos or microphone audio. A separate FlashHead host receives generated speech when that renderer is selected.
- An interrupted transfer is never automatically repeated. Only complete server answers enter history. Stopping speech after the answer has arrived leaves the complete answer in history. Clearing the chat affects this window and does not delete data held by a provider.
- In Local chat, after loading the models, try a second question with the browser offline in the same window. A cold offline reload, a new portrait or another voice can still require files. [The app service worker](../apps/web/public/sw.js) provides a separate offline page.

## Install and verify

Use an Avatar checkout with dependencies installed. For local development, run the provisioning step **before** the web build. The [Hub container](../Dockerfile) and [Pages build](../apps/web/package.json) provision the full kit automatically. The optional files are ignored by Git. Keep the matching worker files and models together.

```sh
pnpm install --frozen-lockfile
node scripts/pocket-avatar.mjs --vision
node scripts/pocket-avatar.mjs --vision --check
pnpm dev:web
```

Open [the local window](http://localhost:5173/?mini=neural). The default installer without `--vision` stages 285.3 MB for Pocket face and speech. The full installation stages about 638.7 MB, including local chat, vision and dictation. The [installer](../scripts/pocket-avatar.mjs) pins source hashes, makes local-only copies of runtime defaults and verifies modified output separately. Its offline check reads local files.

The optional installation needs a server that handles large files and byte ranges. The [nginx configuration](../nginx/default.conf) serves `/pocket/` separately from SPA routing. On Cloudflare Pages the [postbuild step](../scripts/pages-poststrip.mjs) splits oversized model files into 16 MiB pieces. A [Pages Function](../functions/pocket/files/%5B%5Bfile%5D%5D.js) serves the original paths with byte ranges. [Delivery tests](../scripts/pocket-parts.test.mjs) exercise both full and partial reads. Keep the [bundled notices](../apps/web/public/credits/pocket-notices.txt) with the installation.

```sh
pnpm exec vitest run apps/web/src/neural packages/core/src/services/llm/models/portraitChat.node.test.ts
node scripts/check-neural-server.mjs http://127.0.0.1:5173
pnpm check:stories
node scripts/check-neural-window.mjs http://127.0.0.1:5173
```

The server check uses a simulated proxy in Chromium and needs no credentials or model downloads. The full local browser check needs ffmpeg, Chromium and a WebGPU-capable adapter. Pass `--executable-path /path/to/chromium` for another local Chromium installation. If it says that Pocket Avatar needs 16-bit support, use a newer Chromium. Version 161 works on an M2 Max where the bundled 145 doesn’t. The test rejects non-loopback targets, uses Mara as the camera and Jane’s bundled recording as the microphone, and rejects API calls and third-party requests.

### Credits and deployment

Talking avatar by [Steve Darlow](https://darlow.me), [Pocket Avatar](https://github.com/kerpopule/pocket-avatar). Preserve the visible credit, the Apache 2.0 notice and the [CC BY 4.0 model attribution](https://github.com/kerpopule/pocket-avatar/blob/eed577803b3554be3f8d7b0669394bf0a89e678d/MODEL-LICENSE.md). The optional bundle includes original notices and [third-party terms](https://github.com/kerpopule/pocket-avatar/blob/eed577803b3554be3f8d7b0669394bf0a89e678d/THIRD_PARTY.md). Review the separate [Liquid AI model terms](https://huggingface.co/LiquidAI/LFM2.5-VL-450M/blob/main/LICENSE) before distributing that model. Gaussian portrait provenance is in [NOTICE.md](../NOTICE.md#gaussian-heads-and-portraits).
