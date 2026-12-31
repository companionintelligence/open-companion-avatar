# Pocket Avatar assets

[Steve Darlow's Pocket Avatar](https://darlow.me) supplies the SDK, 38 invented people and their portrait renderer. The repository carries the [unchanged SDK build and catalog at eed5778](https://github.com/kerpopule/pocket-avatar/tree/eed577803b3554be3f8d7b0669394bf0a89e678d) and [38 small JPEG previews at 4ce2ebf](https://huggingface.co/darlow/pocket-avatar/tree/4ce2ebf116e04bc211400c10c00ddea5a537ee3b/people). See [the local attribution and license files](../../apps/web/public/pocket-sdk/). Keep the visible credit enabled.

## Check a checkout offline

Use the repository's Node 26 runtime from the repository root. These commands read the bundled files and lock without fetching models.

```sh
node scripts/pocket-assets/prepare.mjs
node --test scripts/pocket-assets/prepare.test.mjs
```

The tests cover checksums, 38 catalog entries, both files of each head, mixed voice IDs, required notices and rejection of stale files. The 64 bundled files total 4,029,292 bytes. The SDK's default model resolver contacts Hugging Face and jsDelivr when used. Load models only after user opt-in. For a preview, use `/pocket-sdk/people/<id>.jpg` instead of the SDK's larger `picture`.

## Prepare a private mirror

The portrait painters, all 38 head packs, larger portraits, reader for user-supplied photos, Kokoro speech, TinyASR and required browser runtimes need roughly 680 MB together with the SDK. The optional LFM2.5-VL-450M adds 319 MB and has separate terms. Review those before using `--with-vlm`. Omit it for a renderer and voice mirror without the on-device language model. The current Pocket conversation flow calls `onDevice()` and needs the VLM when self-hosted.

```sh
mirror="$HOME/companion-static/pocket-sdk"
node scripts/pocket-assets/prepare.mjs --stage "$mirror" --with-vlm
node scripts/pocket-assets/prepare.mjs --verify "$mirror" --with-vlm
```

Choose a new directory named `pocket-sdk` outside the checkout. Staging copies the bundled files, downloads exact revisions and checks size and SHA-256 before exposing each file. Retry the same command after interruption. Existing files with mismatched bytes fail verification. For upgrades, stage a new directory. Only serve the mirror after offline verification passes. The lock stores bytes, SHA-256, optional source and optional upstream path for each entry.

Serve the complete directory at the same origin under `/pocket-sdk/` and build the web app with `VITE_POCKET_SELF_HOSTED=true`. This calls `useAssets('/pocket-sdk/', false)` before initializing the SDK. Serve JavaScript and WebAssembly with their proper MIME types, allow HTTP byte ranges for the VLM, preserve empty Python package files, and keep single-page application rewrites out of this path. Serve the compressed ASR files as raw bytes. Use localhost or HTTPS and a browser offering WebGPU with `shader-f16`. The VLM stores checked chunks in browser Cache Storage even with the SDK asset cache disabled. A private mirror still requires the browser to load and initialize the models.

This subset omits voice copying, whole-body packs, offline stockpiling and the larger 2B model. Verify any wider distribution separately. In particular, the largest optional ONNX file exceeds 220 MB and may exceed a static hosting provider's individual-file limit.


## Build an app with a pinned local model

Choose one profile. Use separate mirrors outside the repository for different profiles. The stage command can download model files. The build reads only the matching locked files and verifies sizes and SHA-256 digests in the output. Keep the generated model directory out of Git.

| Profile | Files and bytes in the verified pack | Included |
| --- | --- | --- |
| `text` | 80 files, 369,933,198 bytes | SDK, licenses, thumbnails, LFM2.5-VL-450M and WASM support. Use the main app's existing avatar and local system voice. |
| `full` | 347 files, 998,981,345 bytes | Adds animated talking portraits and bundled voice assets for the web studio and native bridge. |

These are uncompressed pack sizes. The app, model cache and GPU allocations need additional space. The web workspace already ships some SDK files, so these figures are also different from the increase in download size.

```sh
export POCKET_MIRROR="$HOME/.local/share/companion/text/pocket-sdk"
node scripts/pocket-assets/prepare.mjs --stage "$POCKET_MIRROR" --text-only
node scripts/pocket-assets/prepare.mjs --verify "$POCKET_MIRROR" --text-only
POCKET_PACK=text pnpm --filter @ci-avatar/web build
```

For a portrait build, use a new mirror.

```sh
export POCKET_MIRROR="$HOME/.local/share/companion/full/pocket-sdk"
node scripts/pocket-assets/prepare.mjs --stage "$POCKET_MIRROR" --with-vlm
node scripts/pocket-assets/prepare.mjs --verify "$POCKET_MIRROR" --with-vlm
POCKET_PACK=full pnpm --filter @ci-avatar/web build
```

Set the same two environment variables for the build that actually generates each app's web content. The chosen mirror must match the profile or contain the full set. Omit both variables for the usual build. Use a clean output directory. The packer refuses Cloudflare Pages builds because the model has files above that host's per-file limit. Never upload a stripped pack.

| Target | Build from the repository root | Check before promotion |
| --- | --- | --- |
| Web / WebXR | `POCKET_PACK=full pnpm --filter @ci-avatar/web build` | Serve on localhost or HTTPS. Verify range responses, WebGPU and Cache Storage. |
| Desktop | Pass `POCKET_PACK=full` and the exported mirror to the Tauri build | Check the installed shell's custom protocol, CSP, worker loading and storage. |
| iOS, iPadOS and Android | `POCKET_PACK=text node apps/mobile/scripts/build-store-web.mjs` | Sync the resulting web build into the native target. Confirm byte ranges, storage, launch and background recovery on each device. |
| visionOS | `POCKET_PACK=text pnpm --dir apps/vision-pro build` | This builds a browser preview. Follow the hosted site and container checks below. |
| Unity and Unreal | [Run the bridge](../pocket-bridge/README.md) using the full mirror | The development client displays the workstation's portrait and sends commands to that process. The game executable does not contain these weights. |

### visionOS window and native room

The WebSpatial container loads its site from a configured origin. Create the hosted site with the correct HTTPS report endpoint in the existing build environment. Use the text profile for the window.

```sh
XR_ENV=avp POCKET_PACK=text pnpm --filter @ci-avatar/vision-pro build
```

Deploy that output to the chosen origin, including `/pocket-sdk/`. Keep the pack in the signing environment as well. With `POCKET_PACK=text`, the preview and store pipelines check the origin selected by `XR_PRE_SERVER` or `XR_PROD_SERVER` respectively. Test the installed window before release. The separate Swift immersive room closes the web window and still uses its explicitly connected Qwen4 voice gateway. Choosing Pocket in the window does not move that gateway onto the headset.

### Browser verification

To exercise the 3D chat with outgoing requests blocked, serve the packed web output on loopback and run `node apps/web/qa/pocket-main.mjs PORT` with that port. The test opens a fresh Chromium profile, selects Pocket via its saved preference, asks two synthetic questions and checks for model fetches, answers and absence of capture or network writes. For a text web studio, also run `node apps/web/qa/pocket-text.mjs PORT`. Use an accelerated browser with WebGPU, shader-f16, sufficient storage buffer size and Cache Storage. A passed capability check does not guarantee the model fits while rendering a 3D room.

## Attribution and terms

- The [SDK](../../apps/web/public/pocket-sdk/LICENSE) uses Apache 2.0. Preserve [NOTICE](../../apps/web/public/pocket-sdk/NOTICE), [THIRD_PARTY.md](../../apps/web/public/pocket-sdk/THIRD_PARTY.md) and the [credit guidance](../../apps/web/public/pocket-sdk/CREDIT.md).
- The invented people, painter, motion model and reader by Steve Darlow use [CC BY 4.0](../../apps/web/public/pocket-sdk/MODEL-LICENSE.md). The remaining dependencies keep their individual terms, including the mirrored `photo/LICENSE.txt` and `photo/NOTICE.txt`.
- The optional [ONNX conversion](https://huggingface.co/onnx-community/LFM2.5-VL-450M-ONNX/tree/24e63007ff1aaafbde27c89eb01a0513f4f61482) uses the [LFM Open License v1.0](https://huggingface.co/LiquidAI/LFM2.5-VL-450M/blob/fc6221ca597f3315e4f82fc2df606783267b34ba/LICENSE). Check sections 4 and 5, including the US$10 million annual revenue threshold for commercial use. Keep the included copy of this license with the optional model.
