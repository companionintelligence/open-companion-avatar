# Vanilla client

This app is the consolidated home for the standalone
`CI-Spatial-Agent-Web-2` vanilla Three.js/WebGL/WebGPU/WebXR client.

## Layout

```text
apps/vanilla-client/
├── src/
│   ├── agent/       # OpenAI-compatible agent loop and tools
│   ├── character/   # Rig discovery, animation, gaze, locomotion, lip sync
│   ├── core/        # Renderer, capabilities, and event bus
│   ├── perception/  # Camera, detection, and spatial labels
│   ├── speech/      # STT/TTS adapters
│   ├── ui/          # DOM and in-world HUDs
│   └── xr/          # AR/VR sessions and hit testing
├── public/          # Default robot, audio, and textures
├── server/          # Older Grounding DINO WebSocket server (detection now uses the shared POST /detect)
└── tools/           # Listing capture helpers
```

## Commands

```bash
pnpm dev:vanilla
pnpm build:vanilla
pnpm preview:vanilla
pnpm capture:vanilla
pnpm capture:vanilla-gif
```

The original Web-2 repository remains standalone during the migration. Keep
changes to this app mirrored there until the repository is formally retired.

## Optional on-device WebXR build

Use a separate deployment for Pocket so it can serve the verified SDK from
`/pocket-sdk/` at the origin root. From the repository root, supply the
absolute path to an existing verified mirror and build with Node 22.12+.

```sh
POCKET_PACK=text POCKET_MIRROR=/absolute/path/to/pocket-sdk pnpm build:vanilla
```

Serve `apps/vanilla-client/dist` over HTTPS or localhost with HTTP byte ranges.
Open the page and send text to start the local model. A WebGPU-capable
browser with shader-f16 and browser storage is required. Clear chat stops a
turn, clears the transcript and unloads the model. Cached files can remain.

The ordinary build still uses the configured agent. The Pocket variant
keeps the bundled robot and direct movement controls. It ignores stored and
URL settings, skips telemetry, and has no voice, detection, tool execution
or server fallback. Type on the flat page or in AR where the browser supports
a DOM overlay and a keyboard. VR has captions and no text entry.

Run `pnpm exec vitest run --project vanilla-node` for the client checks,
including [PocketChat.node.test.js](src/agent/PocketChat.node.test.js) and
[XRPanel.node.test.js](src/ui/XRPanel.node.test.js). The tests substitute
a model worker and XR runtime. They do not measure headset compatibility.
