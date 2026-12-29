# A museum demonstration June and Alma can remember

June can start the IBM 2401 in the payroll room. What should Alma remember if the visitor stops June halfway there? The [Director tests](../../packages/engine/src/walk/directedOrder.node.test.ts) put the boundary at contact. Before the switch changes, there is no event to remember. After it changes, stopping the explanation leaves the tape running.

[Six use cases](#common-feature-matrix) · [Research on nine mods](references.md) · [Roadmap](../../ROADMAP.md#shared-scene-interactions) · [Device acceptance criteria](../RELEASE-MATRIX.md)

## Try the payroll room

Use the [local web preview](../../README.md#version-13) and open `/?env=museum-1960s`. Start with June on her own in **Scripted tour**. The [tour console](../../apps/web/src/SceneConsole.tsx) and [guest controls](../../packages/core/src/services/stage/useMuseumGuide.ts) provide a way to try this with the microphone off.

1. Choose **Invite Alma**. Wait for Alma to appear. **Ask Alma** becomes available in the room view.
2. Choose **Exhibits** and select **IBM 2401**. Choose **Show Alma** to return to the room and watch June walk over. Alternatively, type “June, show her how the tape drive works.” You can also speak that request with voice input enabled.
3. When the reels start, listen for June’s explanation. Once **Ask Alma** returns, select it or type “Alma, what did you see?” If Alma witnessed the start, expect “I saw it. June started the tape drive.”
4. For a cancellation test, open a fresh visit, invite Alma again and press **Stop action** while June is still walking. Ask Alma again. The drive should be idle and Alma should have no demonstration to report.

The [visionOS browser shell](../../apps/vision-pro/src/SpatialGuide.tsx) offers a shortcut. Choose **Invite Alma → Show tape drive → Ask Alma**. Both shells use the [same guide logic](../../packages/core/src/services/stage/useMuseumGuide.ts). If the device has no English speech voice, the guest’s answer remains available as a caption.

## Try the other decades

Invite the guest, choose the exhibit, then press **Show** and ask the guest what happened. Each guest remembers only demonstrations witnessed during the current visit.

| Room | Guest | Exhibit | What to watch for |
| --- | --- | --- | --- |
| `museum-1960s` | Alma | IBM 2401 | Tape reels turn |
| `museum-1970s` | Vern | Altair 8800 | Front-panel lights change |
| `museum-1980s` | Des | Amiga 500 | The graphics demo starts |
| `museum-1990s` | Pia | iMac G3 | The browser simulates going online |

Run the [browser checks](../../tests/museum-guest.spec.ts) with `pnpm exec playwright test tests/museum-guest.spec.ts --project chromium`. They open each room in a new browser context with scripted dialogue and no microphone. They check the guest’s reply after the demonstration and after a visitor interrupts the tape-drive walk. Inspect the animation itself in the rendered room.

The [guide tests](../../packages/core/src/services/stage/sceneGuide.node.test.ts) cover visitor wording. The [interaction tests](../../packages/core/src/services/stage/directedInteraction.node.test.ts) simulate a guest following June in each decade. They also move a guest behind a partition and change rooms during a walk. These tests exercise the local engine with synthetic frames. A physical headset, an active Hub account and a production deployment each require separate verification.

## Local interaction contract

Create one [`createSceneInteraction`](../../packages/core/src/services/stage/sceneInteraction.ts) instance from `@ci-avatar/core` per session. Supply a function for the current scene ID and, for a cast, a local [company and permission policy](../../packages/core/src/services/stage/directedInteraction.ts). Keep actor identity separate from the rendered body. Use final visitor input to authorize the request. A response from a language model cannot grant permission.

| Call | What the host should do |
| --- | --- |
| `observe()` | Read the scene, visit, revision, tracking mode, readiness, actor, guests, objects and permitted commands. A pointer identifies a target. Keep positions, raw geometry and private notes local. In a sensed room a ready stage offers only `stop` through this API. |
| `perform(request)` | Submit one offered command with the seven fields in the example. Await its receipt. Malformed input and a reused request ID with different fields return `undefined`. A cached retry with identical fields shares the original promise. |
| `recall(personId)` | Ask for the latest confirmed fact available to this actor or present witness during this visit. Use the ID from the observation. A missing result means there is no first-hand account to quote. |
| `cancel()` and `forget()` | Cancel the pending action, or cancel it and clear the local journal and retry cache. To stop the rest of the animation or speech after contact, issue `stop`. Stopping does not undo a committed change. |
| `request({ visit, revision, command })` | The [original three-field call](../../packages/core/src/services/stage/sceneInteraction.node.test.ts) returns `accepted`, `invalid`, `stale` or `unavailable`. Use `perform` when the caller needs a terminal outcome or a witness record. |

For example, after a visitor selects the idle [museum drive](../../packages/core/src/components/scene/environment/scenes/museum.ts) and asks June to start it for Alma, the host can run the following inside an async handler. The host creates the turn and request IDs once and keeps the same payload for a retry.

```ts
const view = interaction.observe()
const tape = view.objects.find(object => object.id === 'tape' && object.pointed)
const guests = view.guests.filter(guest => guest.name === 'Alma')
if (view.sceneId === 'museum-1960s' && tape?.active === false &&
    guests.length === 1 && view.commands.includes('use-tape')) {
  const receipt = await interaction.perform({
    actor: view.actor,
    recipient: guests[0].id,
    command: 'use-tape',
    visit: view.visit,
    revision: view.revision,
    turnId,
    requestId
  })
  if (receipt?.status === 'completed') {
    return { explanation: receipt.line, witnessed: receipt.witnesses.includes(guests[0].id) }
  }
}
```

### Interpreting the outcome

| Result | What happened | What the guide can say or do |
| --- | --- | --- |
| `completed` | The Director pointed, switched, picked up, placed or stopped. | Use the confirmed line while the turn is current. Wait for the body to finish moving before the next operation. A stop has no exhibit fact. |
| `refused` | The request was stale, unavailable, unauthorized or no longer applicable. | Refresh the observation. Ask the visitor to resolve any ambiguity before trying again. |
| `cancelled` | A stop, replacement order or scene change interrupted the operation before contact. | Drop the pending explanation. Require a fresh request to start again. |
| `failed` | The approach was blocked, the target moved or the state change could not be verified. | Explain the obstacle when known. Leave the failed action out of the witness journal. |

The [Director’s contact checks](../../packages/engine/src/walk/directedOrder.node.test.ts) and [API simulations](../../packages/core/src/services/stage/directedInteraction.node.test.ts) cover the four outcomes. They include overlapping requests, a retry during a walk, a retracted grant, a guest leaving, an occupied slot and a stop immediately after a successful start. The tests also walk every authored scene containing named objects. In the machine room, pick up the spare reel and place it on the tape shelf before putting the cards on the desk.

**What a witness knows.** The [local journal](../../packages/core/src/services/stage/directedInteraction.ts) uses distance within four metres and clearance on the authored floor as a proxy for visibility. It does not measure gaze. Addressing a guest alone gives them no credit. The journal holds up to 48 confirmed facts and the retry cache holds up to 128 requests, including the in-flight operation. Both reset with a new visit. Keep this separate from [personal notes](../../apps/web/src/ensemble/ensemble.node.test.ts) and [position memory](../../packages/agent/src/memory/spatialMemory.node.test.ts).

**Scope.** The receipt applies to a single directed action. Ordinary compound orders, questions and gestures still have a [separate command path](../../packages/core/src/services/stage/stageService.node.test.ts). The [agent tool registry](../../packages/agent/src/tools/toolRegistry.node.test.ts), [cast handler](../../functions/api/scene-turn.ts) and [authenticated voice gateway](../../ops/june/edge/gateway.test.mjs) have distinct roles. A game or network adapter needs its own authenticated session, permission checks and disconnect behavior.

## Voice and room checks

| Check | Local evidence | Verify next |
| --- | --- | --- |
| Microphone ownership | [Push-to-talk tests](../../packages/core/src/services/stt/useJuneTalk.dom.test.tsx) discard late grants and interrupted turns. [Hands-free tests](../../packages/core/src/services/vad/micVadController.node.test.ts) close delayed streams. [Web tests](../../apps/web/src/App.dom.test.tsx) check that input stays off after backgrounding. | Dismiss a permission prompt, switch accounts during startup and reopen the app. Verify that only a fresh opt-in opens the microphone. |
| Speech timing | With synthetic scores, [endpoint tests](../../packages/core/src/services/vad/adaptiveEndpoint.node.test.ts) keep eight 32 ms frames before speech and wait 480 ms after a clear ending or 768 ms for a noisy or uncertain one. | Measure from the last voiced sample through recognition, inference and audible playback. These timings measure the silence detector alone. |
| Tracked seats | [Seat tests](../../packages/engine/src/walk/trackedSeats.node.test.ts) cover reordered observations, moved geometry, ambiguous pointing and lost support. [Floor tests](../../packages/core/src/components/scene/xr/realFloor.node.test.ts) invalidate surfaces on tracking reset. | Move a chair during approach, then select between two similar chairs. Verify that the avatar stays upright or rises when support disappears. |
| XR session recovery | [Startup tests](../../packages/core/src/components/scene/xr/sessionStart.node.test.ts) cover renderer rejection, retry and stale prompts. [Hit-test checks](../../packages/core/src/components/scene/xr/useHitTest.dom.test.ts) reject a source belonging to a previous session. | Deny access, retry, exit during initialization and verify a fresh placement. |

Run the focused checks one at a time from the repository root after installing dependencies. Let asset builds finish before running the web app tests.

```sh
pnpm exec vitest run directedOrder.node directedInteraction.node sceneInteraction.node sceneGuide.node
pnpm exec vitest run useJuneTalk.dom micVadController.node adaptiveEndpoint.node
pnpm exec vitest run apps/web/src/App.dom.test.tsx
pnpm exec vitest run trackedSeats.node realFloor.node sessionStart.node useHitTest.dom
```

## Related systems

| Area | Test coverage | Implication |
| --- | --- | --- |
| Who is present | [Hosted cast tests](../../apps/web/src/ensemble/hosted.node.test.ts) check 21 journey scenes. The [episode catalog](../../packages/core/src/components/scene/environment/live/episodes.ts) includes all four museum decades. | Count the galleries within the 21. Identify a speaker by scene and role, even when the same character appears elsewhere. |
| Where someone is going | [Guest movement tests](../../packages/core/src/components/scene/environment/live/manualWalk.node.test.ts) cover routes around the lead, arriving at a speaker and manual interruption. [Room checks](../../scripts/rooms/rooms.test.mjs) exercise the guide against authored geometry. | A destination, a clear path and an arrival are three different facts. Wait for arrival before describing what is there. |
| What lasts | [Daily life](../../packages/core/src/components/scene/environment/live/life.node.test.ts), [shared plans](../../packages/core/src/components/scene/environment/live/plans.node.test.ts) and [visits](../../packages/core/src/components/scene/environment/live/visits.node.test.ts) cover relationships, competing outcomes, catch-up and rejection of forged progress. | Let the story system own its transitions. Build a replay from confirmed outcomes. |
| Who remembers | [Ensemble tests](../../apps/web/src/ensemble/ensemble.node.test.ts) distinguish route progress, visitor notes, late responses and forgetting. [Hosted turn tests](../../apps/web/src/ensemble/hosted.node.test.ts) check a note about postcards and reject invented actions. | Keep personal notes out of shared object descriptions. Interrupt the gathering for a direct question, then resume from the last confirmed beat. |

## Common feature matrix

Use these scenarios to evaluate each adapter. The table includes proposed integrations. Each adapter must be able to report that a capability is unavailable.

| Use case | Input and minimum scene evidence | Permitted effect and owner | What may persist | Failure or interruption test |
| --- | --- | --- | --- | --- |
| Museum lesson | Point and ask about an exhibit. Resolve room, object and running state. | Guide shows a prop or asks the director to start a demo. | Confirmed stop on a tour, by visitor | Switch decades before contact. The old tape drive stays untouched. |
| Sales or product demo | Ask “show the other one” while comparing two items. Retain selection and approved catalog facts. | Change the virtual preview. Require an explicit separate flow for any purchase or lead submission. | Session selection only | Two matches prompt a question. An unsupported price stays unknown. |
| Everyday help | Say “put that away” with a virtual object selected. Check portability, carrying state and an empty destination. | Director grabs, then places only after a confirmed pickup. | Current virtual placement | Fill the slot during approach. Do not overwrite another item or claim success. |
| Shared story | Address a guest during a gathering. Check participants, current beat and earlier choices. | Cast responds. Story reducer credits a project or changes a relationship once. | Confirmed outcome, with a separate forget control for personal notes | Replay a turn, skip a day and return. No double credit or dialogue leaked to a different guest. |
| Game companion | Ask a follower to wait near an NPC. Check host-supplied actor IDs, permissions, navigation and world events. | Game adapter performs only its eligible verbs. Ambient events may update awareness silently. | Game-owned save state | Despawn the actor or reload a save. Expire the request and suppress repeated reactions. |
| Scan or mixed reality | Point at a surface. Distinguish an imported scan, current tracking and a visitor-supplied label. | Explain uncertainty. An opt-in overlay can mark a location locally. Physical control stays unavailable. | No raw room capture by default | Deny room access or move a table after scanning. Fall back to conversation without claiming a clear path. |

## Platform boundaries

| Target | Source or test reviewed | Next adapter check |
| --- | --- | --- |
| Browser, mobile and desktop shells | [Stage command tests](../../packages/core/src/services/stage/stageService.node.test.ts) separate orders from speech. [Touch tests](../../packages/core/src/components/scene/stage/StageTouch.dom.test.tsx) exercise pointer input. | Resolve touch, typed and final voice input to the same command. Verify each shell independently, including returning from background. |
| WebXR | [Room geometry](../../packages/engine/src/walk/room.node.test.ts), [controller input](../../apps/web/src/walk/inputs.node.test.ts) and [tracking](../../apps/web/src/walk/tracking.node.test.ts) cover separate concerns. The [plane detection draft](https://immersive-web.github.io/plane-detection/) describes polygons and semantic labels. | Treat unavailable labels as unknown. Keep plane polygons local. Drop selection on lost tracking and invalidate moved anchors. |
| Unity on Quest, Android XR and PICO | [Unity gallery tests](https://github.com/companionintelligence/companion-unity/blob/90652073b6fdeade19be8183ed9b09802daa977a/Assets/Apps/Avatar/Tests/Editor/MuseumTests.cs) check four room IDs, demo controls, narration and local replies. | Map authored IDs first. Probe [Quest MRUK anchors](https://developers.meta.com/vr/reference/mruk/v210/class_meta_x_r_m_r_utility_kit_m_r_u_k_anchor/) and [Android XR plane tracking](https://developer.android.com/develop/xr/openxr/extensions/XR_EXT_spatial_plane_tracking) separately. Verify availability on Aura and PICO individually. Stay in authored mode if support is unknown. |
| visionOS | [Navigation fixtures](../../apps/vision-pro/tests/JuneNavigationTests.swift) exercise synthetic surfaces. Apple describes [mesh anchor updates](https://developer.apple.com/documentation/visionos/applying-mesh-to-real-world-surroundings). | Model anchor addition, update and removal as local map changes. Recheck a path after obstruction. A simulator fixture cannot certify room sensing. |
| Unreal and Pixel Streaming | [Gallery packing](https://github.com/companionintelligence/CI-MetaHuman/blob/b465e9be01461d52edd5f16c5f2bf8b9120329cb/Deployment/museum/test_pack.py), [control and audio relay](https://github.com/companionintelligence/CI-MetaHuman/blob/b465e9be01461d52edd5f16c5f2bf8b9120329cb/Deployment/museum/test_live_feed.py) and [receiver checks](https://github.com/companionintelligence/CI-MetaHuman/blob/b465e9be01461d52edd5f16c5f2bf8b9120329cb/Deployment/pixelstreaming/test_june_receiver.mjs) cover distinct paths. | Bind the controlling viewer to a visit. Use [Smart Object slot claims](https://dev.epicgames.com/documentation/unreal-engine/smart-objects-in-unreal-engine---overview?lang=en-US) or equivalent local reservations. Release on refusal, disconnect or completion. A video frame cannot confirm an action. |

## Verification before a live rollout

- **First fixture.** Replay the [directed interaction tests](../../packages/core/src/services/stage/directedInteraction.node.test.ts) in each adapter. Add two simultaneous users and a disconnect during approach. Compare object IDs, allowed commands, reasons, final state, witnesses and exactly one result per valid request.
- **Browser startup.** The [Bay 07 preload checks](../../apps/web/src/lib/bay07Preload.node.test.ts) cover the explicit `/?live=june&env=retrofutura` entrance. Compare fresh contexts with and without the hints. Expect one transfer each for the avatar, motion and room. Check request start, response end, avatar and room visibility, and usable input individually. Repeat with data saver and limited device memory. A resource finishing early does not establish that the scene is usable.
- **Performance.** Measure navigation start to the first interactive frame separately from the last voiced input sample to the first audible reply. Report recognition finalization, first model token, first speech bytes and playback onset on a shared monotonic timeline. Keep interrupted, missing and wrong-host turns visible. A fast speculative transcript or an earcon cannot end the timer.
- **Cold evidence.** Split a fresh browser profile, a restarted proxy, cold model and speech workers, and all components cold together from warm repeats. Record the route, model, worker readiness and sample count. For each target report median, p95, maximum and count at or above 2,000 ms. Require zero misses and zero failed turns for a claim that every measured turn met the target. An unverified serving host or unobserved cold layer leaves that cohort unverified.
- **Privacy.** Verify cancellation and local urgent handling with [live voice tests](../../scripts/rooms/liveVoice.test.mjs), worker identity with [guide tests](../../scripts/rooms/guide.test.mjs), and session limits with [gateway tests](../../ops/june/edge/gateway.test.mjs). Keep credentials, transcripts, account IDs, room coordinates, visitor notes and raw audio out of routine metrics. Store separately authorized demo recordings privately.
