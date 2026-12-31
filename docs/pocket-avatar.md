# Pocket portraits in Companion Avatar

## Chat on this device

In a [native mobile build](../packages/pocket-native/README.md) or a [packed browser build](../scripts/pocket-assets/README.md#build-an-app-with-a-pinned-local-model), choose **Settings → Replies come from → Pocket AI · on this device → Save**. Type a question. The current 3D avatar stays in the room. Selecting Pocket starts model loading in the background. The native mobile package includes two offline voices. A packed browser can use a compatible local system voice. Captions still work without one. Microphone transcription is a separate setting. For a fully local test use the keyboard and leave the mic off.

On visionOS, open the native room, choose **Pocket · on this device** and type a question. That choice controls the room guide. The web window has separate settings. The native pack handles text and spoken replies. Camera questions use the separate vision studio.

While the model prepares a reply, the nonimmersive room renders on demand and requests a frame every 200 ms to keep the avatar moving. This frees GPU time for inference. Normal rendering resumes at the first sentence or when the turn ends. Immersive sessions keep their XR frame loop. The [standalone WebXR client](../apps/vanilla-client/README.md) also has an optional text build.

The Pocket provider keeps four complete question and answer pairs in memory. Clearing the conversation, changing the avatar or switching reply sources drops that context. Private turns never populate a later server prompt. Pocket disables the online cast and studio improvisation. The urgent-message response and explicit room guide entries still take priority. A missing model or unsupported device produces an error. If the worker makes no progress for 90 seconds, the app stops that turn and offers a retry. Switching to the Hub is a separate choice.

The model is Liquid AI's LFM2.5-VL-450M. It can misstate facts, especially in follow-ups. Prefer the museum's recorded descriptions for precise labels. The Studio and bridge use small exhibit notes for common questions. General questions are generated locally. Pocket TTS is an independent speech service with a similar name.

## Try a talking portrait

Open **Gallery → People → Pocket portraits** on the web or go to `/pocket.html`. Pick a face and choose **Start text chat** to talk without starting animation, camera or audio. In a full build choose **Load** followed by the person's name for a talking portrait. **Preview voice** uses the character's assigned speaker. **Enable local chat** adds the optional language model. Packed builds leave studio camera and dictation off. In a packed mobile build, open **Gallery → People → Pocket portraits** to chat with a still portrait while the 3D room is closed.

### Optional camera in the unpacked web studio

Choose **Enable local chat & vision**. Send text with the arrow. To share a single view with the local model, choose **Camera on**, frame an object and choose **Ask with frame**. A reply marked **You + frame** used a picture.

The camera starts facing you. Switch to the rear camera where available. The selfie preview is mirrored. The model receives the original orientation so signs are readable. Choosing **Make a portrait from this camera** is separate from asking a question. Use your own face or obtain permission, select the checkbox and capture. The original character supplies the voice. Close or reset the session to discard it. Speech input is a separate two-step choice. **Load dictation** gets Whisper. **Dictate one question** records one utterance locally and puts the result in the text box for review.

## Integration decision

[Steve Darlow’s Pocket Avatar 1.5.1](https://github.com/kerpopule/pocket-avatar/tree/eed577803b3554be3f8d7b0669394bf0a89e678d) is a good fit for a front-facing speaker on supported devices. Keep the existing articulated rig for room-scale scenes. The two clients can share safety checks, text and voice recordings. They solve different rendering problems.

| Capability | Pocket client | Existing Companion route |
| --- | --- | --- |
| Casting | 38 fictional portraits, their default voice mappings, or a consented snapshot | The existing gallery owns the 3D cast. Matching names do not share identity or chat history. |
| Appearance | A new face is analyzed once. Prepared heads can skip that step. A small, shared WebGPU painter draws the result. | June's mesh, morph targets, hair, skeleton and renderer belong to the engine. |
| Motion | Speech samples drive short motion windows, followed by display-time interpolation. Gaze, blink and lips are handled by the portrait renderer. | `ci.face.v1` carries timed controls, stop events and facial weights to Unity and Unreal. Locomotion, hands and contact remain in those rigs. |
| Inference | An optional local LFM2.5-VL-450M handles text and selected frames, with four completed turns of in-memory context. | Qwen4 via authenticated Hub routing remains available to the existing experiences. This page has no Hub credentials or server fallback. |
| Voice | The SDK voices streaming sentences with Kokoro. Companion’s local Whisper worker supplies editable dictation. `PocketSession.play(blob)` can animate a supplied recording. | The measured live demos used remote Qwen4 and Kokoro, test speech and a shared playback clock. |
| Seeing | Explicit one-frame image question, capped at 512 pixels on the long edge | A tracked room needs metric geometry, anchors, object identifiers, permissions and action validation. No depth, mesh, identity, location or manipulation authority is inferred from a photo. |
| Targets | Standalone web document with WebGPU, shader-f16, workers, WASM and secure context | Existing WebXR, Unity and Unreal clients keep their native control paths. This integration does not add a headset passthrough API. |

## Source review

* [Photo and actor lifecycle](https://github.com/kerpopule/pocket-avatar/blob/eed577803b3554be3f8d7b0669394bf0a89e678d/src/index.ts) supports changing the face, speaking generated lines, playing a recording, interrupting speech and releasing workers. We use the low-memory path with the credit and AI label visible. Switching prepared portraits reuses the actor. A custom capture gets a separate actor without a persistent photo key, exported face pack or cloning step. The upstream body, publishing and filming flows stay outside the gallery.
* [Audio and motion](https://github.com/kerpopule/pocket-avatar/blob/eed577803b3554be3f8d7b0669394bf0a89e678d/src/photo/live.ts) run on separate clocks. The planner uses an 80-picture window at 25 Hz with overlap. The SDK schedules the first sound after the facial player signals readiness. Network time to first token, audible latency and rendered frame rate must be measured independently. The quoted 2.1 MB painter is one part of the stack. Python, OpenCV, MediaPipe, workers, ONNX, weights, audio and the browser itself contribute time and memory.
* [The brain adapter](https://github.com/kerpopule/pocket-avatar/blob/eed577803b3554be3f8d7b0669394bf0a89e678d/src/brains.ts) exposes on-device, server and OpenAI-style routes. Only the first is wired here. The model runs in a singleton worker, so turns are serialized. Each ask gets a fresh look closure scoped to its own abort signal. If the user cancels during bitmap creation, the late bitmap is closed. A text-only question cannot inherit an image. The upstream [English intent filter](https://github.com/kerpopule/pocket-avatar/blob/eed577803b3554be3f8d7b0669394bf0a89e678d/src/brain/words.ts) can skip a frame, for example for a joke or a fixed arithmetic response. Prior text can retain descriptions of an earlier image. Reset the session to clear it.
* [Device model storage](https://github.com/kerpopule/pocket-avatar/blob/eed577803b3554be3f8d7b0669394bf0a89e678d/src/brain/stock.ts) checks downloaded pieces and resumes partial downloads in Cache Storage. Even with a local mirror, the VLM cache can survive a page reset. Browser data controls remove it. No offline promise applies to a first visit or a browser which evicts storage.
* [The local client](../apps/web/src/pocket/client.ts) applies Companion's urgent-message response before model generation. Treat generated descriptions as untrusted. They are displayed as text and cannot issue commands. The SDK's small-model style rules assume a person facing the camera and may misdescribe objects or a rear view. Never use visual guesses to navigate, identify people, make safety decisions or infer private traits.

## Privacy and distribution

[The preview controller](../apps/web/src/pocket/camera.ts) requests video with audio disabled only after a tap. It stops tracks on switch, close, page hide, navigation and playback error. A late permission response cannot revive a closed stream. A camera portrait and a visual question are independent one-shot actions. No microphone runs in the background. The page uses a separate build entry without the main app's analytics, reporting or sign-in bootstrap. Microphone and camera permissions require localhost or HTTPS. Embedded webviews and headset browsers may restrict them independently.

By default the app serves the SDK and thumbnails locally. After opt-in the upstream runtime fetches static dependencies from Hugging Face and jsDelivr, which receive normal download metadata such as network address and requested asset. No application code uploads captured frames, chat or audio. Prefer a verified same-origin mirror for controlled demos. Optional Whisper dictation is a separate model download from Hugging Face even with the Pocket mirror. Default mobile store builds exclude the studio. An explicit text or full pack adds it without camera or dictation.

Keep [the SDK notice and license files](../apps/web/public/pocket-sdk/), credit Steve Darlow and retain the [CC BY 4.0 attribution for the characters and models](../apps/web/public/pocket-sdk/MODEL-LICENSE.md). Check the separate [Liquid AI license](https://huggingface.co/LiquidAI/LFM2.5-VL-450M/blob/fc6221ca597f3315e4f82fc2df606783267b34ba/LICENSE), especially commercial eligibility and the revenue threshold, before distribution. Review all [third-party notices](../apps/web/public/pocket-sdk/THIRD_PARTY.md). The model mirror stays outside Git.

## Build and verification

Follow the [pinned mirror procedure](../scripts/pocket-assets/README.md) for a private build. Set `VITE_POCKET_SELF_HOSTED=true` when building the web app and serve the verified complete directory, including the optional VLM, at `/pocket-sdk/` with byte ranges and correct JavaScript and WASM MIME types. An ordinary checkout contains no heavyweight weights. The default upstream path uses a mutable asset base for some assets. The verified mirror is the reproducible option.

From the repository root, with project dependencies installed, run the following. The last command expects a local mirrored build on the indicated port and a compatible Chromium with WebGPU.

```sh
node scripts/pocket-assets/prepare.mjs
node --test scripts/pocket-assets/prepare.test.mjs
pnpm exec vitest run apps/web/src/pocket/pocket.dom.test.ts packages/core/src/services/llm/config/urgentReply.node.test.ts
node apps/web/qa/pocket.mjs 61772
```

The browser scenario replaces the camera with a red canvas, prevents all external requests and uses actual WebGPU inference. It covers denied and late permissions, switching, consent, text-only follow-up, interruption, portrait changes and reset. Model answers vary. An ordinary browser can still refuse WebGPU even where the QA browser exposes it.

### Local findings

| Test | Observed | Limit |
| --- | --- | --- |
| Render matrix | 38/38 heads visible on Apple WebGPU in Chromium with matching default voice IDs | Renderability does not certify every voice or language |
| Fresh portrait | 7 fresh browsers, 3.761–5.599 s to actor creation, median 4.213 s | Excludes voice, VLM and display fade |
| Change portrait | 31 in-process changes, median 2.298 s, 8 under 2 s | Independent SDK trials |
| Fictional photo | Two Mara image imports created an animated actor in 16.98 and 19.13 s | No personal photo or real camera |
| Vision | Synthetic red frame correctly described, followed by text about a floppy disk | Color recognition alone does not establish scene understanding |

One long local answer exceeded a 60-second browser assertion. A longer run completed both turns. Keep the local option explicit. For conversational work with a strict two-second budget, use the separately measured Hub and rig path. Profile model evaluation, local synthesis and first audible output on each target before considering automatic selection.

## Native museum displays

Use the [native bridge setup and tests](../scripts/pocket-bridge/README.md) with the Unity portrait panel or the Unreal Linux Development museum. It supports reviewed single images and a separate, read-only Hub conversation mode. The renderer and the operator’s model mirror run outside the engine. The standard scenes, app store builds and web camera flow keep their existing entry points.
