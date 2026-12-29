# A walk through four decades of computing

It’s Friday. A worker opens a pay slip and finds a shift missing. Where would you look first? Start with
the card in the 1960s room. By the last room, see if you can trace a web page back to its source just as easily.

## Visit with June

Open **1960s · The payroll room** in the [scene gallery](SCENES.md), or add `?env=museum` to the app address.
On the scripted tour, ask **“Give me a tour”** to visit four exhibits. Try **“Tell me a story”** for a scene from
everyday life, then **“Quiz me”** and **“What’s the answer?”**. The stories are imagined. The dates and equipment
notes below come from museums, manufacturers and contemporary documents.

Choose **Exhibits** to see the hardware up close on a flat screen. Move between exhibits with the arrows,
or pick a machine by name. Choose **Explain** to hear June. The Apple II and IBM 5110 share a table
and have separate buttons. **Room** brings back your previous view. Use the decade menu to start a new
conversation in another room, including the original Machine room and Bay 07. In Bay 07 try “What was a
payroll run like?” In the Machine room, first say “Put the spare reel on the tape shelf.” Once the desk
is clear, say “Take the time cards to the desk.” The [prop tests](../packages/core/src/components/scene/environment/scenes/props.node.test.ts)
exercise both moves. The [console tests](../apps/web/src/SceneConsole.dom.test.tsx)
cover the close-up controls. In a headset the camera stays with your head.

The sixteen stations show seventeen computers and peripherals. The new machines are original, simplified
Three.js models built in [the museum renderer](../packages/core/src/components/scene/environment/museum).
The visual references included the [retro computer collection](https://sketchfab.com/HansWurschd/collections/retro-computers-03c2ea2decb443f8aabaf2c5d8039a7e)
and [Cray-1](https://sketchfab.com/3d-models/cray-1-supercomputer-0ef677a2d6f04007a554b023126e6cb7).
The screen contents are illustrative. “Go online” changes a screen locally. It makes no request to a website.

The [museum tests](../packages/core/src/components/scene/environment/scenes/museum.node.test.ts) check these
prompts, each stop and the start and stop commands below. The [scene tests](../packages/core/src/components/scene/environment/scenes/scenes.node.test.ts)
check the walking routes and the names you can use after “Show me”.

| Room address | Start the demonstration | Stop it |
| --- | --- | --- |
| `?env=museum-1960s` | Wind the reels | Stop the reels |
| `?env=museum-1970s` | Run the program | Stop the program |
| `?env=museum-1980s` | Start the demo | Stop the demo |
| `?env=museum-1990s` | Go online | Disconnect |

## 1960s · The payroll room

**How did a stack of cards become a stack of pay slips?**

IBM announced the **1401 processor** in October 1959. A **1402 card reader** could take in 800 cards a minute.
A payroll program could calculate wages from the hours on those cards. The original **1403 printer** could put
600 lines on paper each minute. How many lines would you see after ten seconds? [IBM’s history of the 1401](https://www.ibm.com/history/1401)
describes the three machines and how companies used them.

Ask June to wind the **2401 tape drive**. The reels belong to a later generation in this comparison.
The nine-track 2401 stored data for [System/360, introduced in 1964](https://www.ibm.com/history/system-360).
See [The Evolution of Magnetic Storage](https://archive.computerhistory.org/resources/access/text/2023/12/102803792-05-01-acc.pdf#page=6)
for the change in tape format.

## 1970s · Who gets a computer?

**If you could take one machine home, which would you choose?**

- Follow the curve of the **Cray-1**. Its shape shortened the wires between components, saving time as
  signals traveled through them. [Computer History Museum, 1976](https://www.computerhistory.org/timeline/1976/)
- The [Altair 8800 kit made the cover of a magazine in 1975](https://www.computerhistory.org/timeline/1975/).
  Look for the switches and lights, then the separate floppy drive. [MITS described its disk system in 1975](https://bitsavers.computerhistory.org/pdf/mits/8800/Altair_Computer_Report_1975.pdf#page=5).
- A shopkeeper could try a new rent figure in a spreadsheet and watch the totals change.
  The [Apple II arrived in 1977, followed by VisiCalc in 1979](https://www.computerhistory.org/revolution/personal-computers/17/300/1162).
  Beside it, ask **“What is the portable computer?”** The [IBM 5110 appeared in 1978](https://www.bitsavers.org/pdf/datapro/datapro_reports_70s-90s/IBM/M11-491-25_7805_IBM_5110.pdf#page=1)
  with a keyboard and a [five-inch screen](https://computermuseum.informatik.uni-stuttgart.de/ftp/ibm/ibm5110/SY31-0550-1_IBM5110_MaintenanceInformationManual_Jun1978.pdf#page=86).
- Digital announced the **VAX-11/780** in 1977. It used virtual memory to let programs address more space than
  the physical memory installed. [Datapro’s VAX-11/780 report](https://bitsavers.computerhistory.org/pdf/datapro/datapro_reports_70s-90s/DEC/M11-384-40_8004_DEC_VAX-11_780.pdf#page=1)

## 1980s · Pixels and sound

**You and a friend are making a game. What would you give the player to see, hear and control?**

- The **Commodore 64** came with 64 kilobytes of memory. Its sound chip had three independent voices.
  How many would you save for effects? [Commodore’s 1982 brochure](https://s3data.computerhistory.org/brochures/commodore.commodore64.1982.102646264.pdf#page=7)
- Start the **Amiga 500** demo. Watch for shapes that move while other parts of the picture stay still.
  The [Smithsonian’s Amiga entry](https://www.si.edu/object/commodore-amiga-500-microcomputer%3Anmah_834010)
  explains why its graphics and sound appealed to players in 1987.
- Remember the VAX in the previous room? By May 1985 Digital had introduced the **MicroVAX II** with a single
  processor board. [Digital’s timeline](https://archive.computerhistory.org/resources/text/DEC/dec.digital_%28DEC%29_timeline_1957-1997.102630354/timelinetext.htm)
- Look at the mouse beside the original **Macintosh**. Which parts of your game could you control by pointing?
  [The Computer History Museum’s 1984 Macintosh](https://www.computerhistory.org/revolution/artifact/303/1203)
  and [Apple’s illustrated guide](https://archive.computerhistory.org/resources/text/Apple/Apple.Macintosh.1984.102646178.pdf#page=14)
  show the desktop and input devices.

## 1990s · Going online

**Where does a web page live before you ask for it?**

Tim Berners-Lee had the first web browser and server running at CERN by the end of 1990.
A **NeXT workstation** hosted a site that explained the web itself.
[CERN’s history of the web](https://home.cern/science/computing/the-birth-of-the-web/short-history-web/)
describes the [first website](https://home.cern/science/computing/the-birth-of-the-web/).

Find the modem by the **Pentium PC**. Intel introduced the [Pentium processor in March 1993](https://www.intel.com/pressroom/kits/quickrefyr.htm).
A [dial-up modem](https://www.computerhistory.org/revolution/networking/19/371) used a telephone line.
What happened when someone else in the house needed to call a friend?

Try **“Go online”** on the **iMac G3**. June simulates a browser asking for a page.
[Apple’s original iMac specifications](https://support.apple.com/en-us/112281) list the August 1998 release,
display, processor and modem. Then imagine leaving the house. A traveler could still read an encyclopedia on
a CD-ROM with a laptop such as the [1994 IBM ThinkPad 755CD](https://www.os2museum.com/wp/ibm-thinkpad-755cd/).
What would it take to get a newer edition?

## Share the rooms with Unity and Unreal

The [exporter](../packages/core/export-museum.ts) calls the same [room builder](../packages/core/src/components/scene/environment/museum/build.ts) as the web app. It writes the wide layout. Use Node 26, the repository's pnpm version and a fresh output folder. From the repository root, start Vite on loopback.

```sh
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
pnpm --filter @ci-avatar/web build
pnpm --filter @ci-avatar/web exec vite --host 127.0.0.1 --port 5173 --strictPort
```

In another terminal, run the exporter and the [room](../packages/core/src/components/scene/environment/museum/museum.node.test.ts) and [guide tests](../scripts/rooms/guide.test.mjs).

```sh
export MUSEUM="$(mktemp -d)"
node scripts/rooms/export-museum.mjs "$MUSEUM" http://127.0.0.1:5173
pnpm exec vitest run scripts/rooms/{guide,liveVoice,dedicated}.test.mjs packages/core/src/components/scene/environment/museum/
```

Stop Vite once the four room summaries print. Keep the output together. The root `museum.json` holds the guide facts and controls. Unity uses the self-contained GLBs with named moving parts. The Unreal authoring tools use the per-room mesh JSON and PNG files. Mesh positions and pivots use the web scene's world coordinates in metres with Y up. The export leaves out the host character, camera and account data. Import June separately in each engine.

## Ask June a live question in a private simulator

Try “How do the hours on my time card become a paycheck?” Then ask “What would happen if the card never reached the reader?” Compare June's answers with the labels. Select **Wind the reels** yourself. The [guide](../scripts/rooms/guide.mjs) treats model output as speech. The app handles the exhibit controls.

Use a trusted single-user machine. Set up Kokoro and the four voice files as in [Live stories](../scripts/live-stories/README.md#run). Only its speech synthesizer is needed here. Set `AVATAR_TTS_PYTHON` and `AVATAR_VOICES` for that environment. Unset `AVATAR_ROOM` and `AVATAR_ROOM_ONNX` so the British voice is available. Keep the inference-only key in a private, owner-readable file outside the project and web root. Set `AVATAR_KEY_FILE` to its path on the server alone. Use a test account authorized for your Hub. Pin its exact HTTPS origin without a trailing slash in a private environment file as `AVATAR_MUSEUM_TRUSTED_HUB`. Set `AVATAR_EXPECTED_NODE` to the worker’s short name in that file. If the pinned Hub is also the selected worker and reports itself as local under a different hostname, set `AVATAR_MUSEUM_LOCAL=1` after verifying the alias.

```sh
export AVATAR_HUB="$AVATAR_MUSEUM_TRUSTED_HUB"
export AVATAR_CONTEXT_TIER=1m
node scripts/rooms/guide-server.mjs "$MUSEUM/museum.json"
```

- **Browser** — open [the local museum](http://127.0.0.1:53967/?env=museum) with a fresh profile. Wait for the same-origin connection check. It asks the model for a short readiness reply. Type a question to hear June. The standard public build keeps the scripted tour.
- **Unity** — set `COMPANION_MUSEUM_BRIDGE=http://127.0.0.1:53967/museum` for the simulator process before launch.
- **Unreal** — launch the staged museum with `MHLLM_MUSEUM_LIVE=1` and the bridge on the same loopback port. Keep live mode off when using only the exhibit notes.

### First spoken reply

With the [live guide controls](../apps/web/src/SceneConsole.dom.test.tsx) enabled, choose **Meet June** before asking a question to hear the AI introduction while you explore the room. You can also ask right away. If the introduction is interrupted or muted, it stays due. The [audio tests](../packages/core/src/services/tts/ttsService.dom.test.ts) check completion, cancellation and mute.

The [browser guide](../scripts/rooms/webGuide.mjs) starts sending phrases after it verifies the serving worker. The browser uses the same timed speech endpoint for each phrase. A failed or cut-off turn cannot become conversation history. See the [streaming tests](../scripts/rooms/liveVoice.test.mjs) and [browser interruption tests](../packages/core/src/services/llm/models/llmProxy.node.test.ts). A legacy whole-answer relay still waits for the full reply.

For a simulator timing check, record the input and playback on one audio timeline. Measure the gap from the final voiced sample of the question to the first voiced sample of the answer. Count the introduction separately, preserve pauses and check the exported file against the original. Record the room load time, model readiness, recognition path, serving host and first turn separately from follow-ups. Keep captures and request IDs private.

### Native guide connection

The [loopback server](../scripts/rooms/guide-server.mjs) receives a typed question, room ID and session ID from a native client. The Hub sees the room facts, question and up to four earlier exchanges for that room. The server drops idle histories after fifteen minutes on the next turn. Local speech synthesis produces a mono 24 kHz WAV and mouth timings. The server logs route and timing information without recording the dialogue. Treat the browser and native chat displays as private.

Native simulator clients can opt into [phrase playback](../scripts/rooms/liveVoice.mjs) by adding `"stream": true` to the `POST /museum` JSON body with `room`, `session` and `question`. Use the HTTPS Hub settings above. The whole-answer relay does not support streaming. The default clients still receive a single WAV.

Read the newline-delimited JSON response in order. The first live row contains the verified `route`. Queue each following `text` phrase with its base64 WAV in `audio.audio` and phrase-relative `audio.timings`. Play the first phrase while the model finishes the rest. Only a final `done: true` row confirms a complete answer. A local safety response is a single terminal text row. On cancellation or an incomplete stream, discard queued audio and mouth cues. Never retry a visitor question automatically. Streamed and whole-answer sessions keep separate histories, so use one mode throughout a visit.

For repeated guide launches, start the [local speech pool](../scripts/rooms/SPEECH-POOL.md) once and set `AVATAR_MUSEUM_SPEECH_SOCKET` for the guide. The pool handles only the museum voice. The guide checks the socket before listening and on each `/health` request. An unavailable configured pool fails closed. See [the local speech tests](../scripts/rooms/speechPool.test.mjs).

If your tour always starts in a particular room, set `AVATAR_MUSEUM_START_ROOM` to its exact catalogue ID along with `AVATAR_MUSEUM_WARM_POOL=1`. This sends that room’s guide instructions and exhibit descriptions with the synthetic startup request to the configured Hub. Use it only with a catalogue you intend to send. The [preparation tests](../scripts/rooms/preparePool.test.mjs) cover room selection and rejection of unknown IDs. Leaving the room unset keeps the probe generic.

For one authenticated startup probe set `AVATAR_MUSEUM_WARM_POOL=1` before launching the guide. It runs alongside speech loading. The server waits for a complete reply from the configured Ollama worker, with a 15-second probe timeout. The probe uses a new session and a fixed prompt, discards its reply and never replaces per-turn verification. Use this only with the pinned HTTPS Hub. The relay and dedicated socket are incompatible with this setting. A failed probe prevents startup. See the [pool preparation tests](../scripts/rooms/preparePool.test.mjs).

If the host can keep a second local Kokoro process resident, set `AVATAR_VOICE_FAILOVER=1`. The second process starts in parallel and can take over a delayed or invalid phrase. See [local speech workers](../scripts/live-stories/README.md#local-speech-workers). Both options default to off.

A successful `GET /health` confirms speech startup only. Check that a real answer has `live: true`, that `served` matches `AVATAR_EXPECTED_NODE` and that `model` is `qwen4:35b-a3b`. The guide rejects incomplete replies and other serving nodes. Urgent messages use the app's local safety response. The [guide tests](../scripts/rooms/guide.test.mjs) exercise these distinctions, session separation, cancellation and audio timing. Close the server and revoke the temporary account key after the session.

### Dedicated museum worker

The [dedicated adapter](../scripts/rooms/dedicated.mjs) is optional. Set `AVATAR_MUSEUM_DEDICATED_SOCKET` to an absolute path to an owner-only Unix socket on the simulator host to opt in for streamed `POST /museum` turns. The operator must provision an authenticated private transport to the designated worker. The bridge must pin its destination and check residency and model identity. Never set this variable in the public build.

The bridge accepts `POST /api/chat` with streaming Qwen4 35B A3B, a 4,096-token context, thinking disabled and `keep_alive: -1`. It must set `X-June-Host` to the verified worker name, send `X-June-Route: dedicated` and `X-June-Backend: ollama` and return newline-delimited Ollama records. The [contract tests](../scripts/rooms/dedicated.test.mjs) cover private socket permissions, placement, model, completion, early speech and interruption. Request IDs for this mode are generated locally. Missing or invalid configuration fails the opted-in turn. Normal browser chat and whole-answer calls continue through the existing Hub settings.

For live measurement, prepare the service once and create separate room sessions for visitors. Log process readiness, last input to first audible output and player startup separately. The private server holds recent turns in process memory. Close it and the transport after a private test.

## Hair and portrait view

Choose **June’s hairstyle** in any decade before entering VR. **Velvet bob** is the starting
look. Try **High ponytail** to watch the tail swing on a turn or **Long waves** to check the
ends against the blazer. **Breeze** adds air movement. **Original** restores June’s original
mesh. Choose **Close-up** to inspect the hairline. Switching to a different guide hides these
controls. The museum remembers a look in this tab when browser storage is available.
The [controls test](../apps/web/src/SceneConsole.dom.test.tsx) and
[framing tests](../packages/core/src/components/scene/bayFraming.node.test.ts) cover these views.

The [web solver](../packages/core/src/components/scene/avatar/hair/motion.ts) updates paired
vertices along sixteen sample points per lock. The existing head and eyelash meshes keep
their morph buffers. A temporary triangle mask hides the tie and the rear strands.
The ends respond to acceleration and turn with the jacket. Highlights follow the bend of
each lock. Shoulder, collar and skull contacts use rounded volumes. The solver settles the
ends at load and after a large jump. An OS reduced-motion preference suppresses spring lag
and wind. Loose ends can still cross clothing in extreme poses.

[Motion tests](../packages/core/src/components/scene/avatar/hair/motion.node.test.ts) cover
pinned roots, gusts, pause recovery, reduced motion and the first two frames at 24–120 Hz.
A second test turns the shoulders relative to the head during a stride. It checks the lock
centres against both shoulders and compares the tips at matching times at 24 and 90 Hz.

June uses the same vowel limits for recorded phoneme timings and the timed fallback of a
streamed face track. Full closures for sounds such as **p** remain possible.

### Rebuild privately

From the repository root with the workspace dependencies installed, use a scratch directory.
The first command writes uncompressed guide data for interchange and the web assets. Each web
style adds one cutout draw. The bob and waves include a short web-only underlayer at the part.
The [generator](../scripts/june-hair.mjs) draws the fibre atlas and creates the guides from
June’s neutral head measurements in metres.

```sh
out="$(mktemp -d)"
node scripts/june-hair.mjs "$out" packages/core/src/components/scene/avatar/hair
```

The optional [Unreal export](../scripts/export-june-strands.mjs) uses Bun and a separate
[mesh-2-hair checkout at 7024f03](https://github.com/vibegameengine/mesh-2-hair/tree/7024f0399b3382e0c490a2a0fcf12e113f9886e9)
with its dependencies installed. The exporter expands each base guide into 72 curves,
including two guides. It writes head-relative Alembic files in centimetres for the museum
FBX with Unreal XYZ corresponding to glTF ZXY. Keep the exported files in the scratch
directory. Only the packed cards and atlas belong in the web application.

```sh
bun scripts/export-june-strands.mjs "$out" /path/to/mesh-2-hair
```

With a local museum server running, the [Quest 3 simulator test](../scripts/check-june-hair.mjs)
visits four rooms, switches hairstyles, checks the original face indices return, watches the
position buffer update in XR and operates one exhibit per room with a simulated controller.
It measures the walk in world space and the tips relative to the head, then asks for an
explanation and checks that speech shapes move during audio playback with the mic off.

```sh
node scripts/check-june-hair.mjs http://127.0.0.1:5173
```
