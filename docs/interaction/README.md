# One way to ask June what she can do here

Start with a precise question. **Can June start the tape drive I just pointed at?** In a museum she can offer the controls authored for that exhibit. In a scanned room, a similar shape is only an observation. If the visitor changed rooms while she was speaking, the old request must expire.

[Research on nine mods](references.md) · [Delivery order](../../ROADMAP.md#shared-scene-interactions) · [Device acceptance criteria](../RELEASE-MATRIX.md)

## What changed in the repository

Source review through `131f843e` (#344). These links identify the checks that specify behavior. They do not certify a deployment, a live inference route or a headset run.

| Area | Evidence since the earlier museum work | Implication |
| --- | --- | --- |
| Who is present | [Hosted cast tests](../../apps/web/src/ensemble/hosted.node.test.ts) check 21 journey scenes. The [episode catalog](../../packages/core/src/components/scene/environment/live/episodes.ts) includes all four museum decades. | Count the galleries within the 21. Identify a speaker by scene and role, even when the same character appears elsewhere. |
| Where someone is going | [Guest movement tests](../../packages/core/src/components/scene/environment/live/manualWalk.node.test.ts) cover routes around the lead, arriving at a speaker and manual interruption. [Room checks](../../scripts/rooms/rooms.test.mjs) exercise the guide against authored geometry. | A destination, a clear path and an arrival are three different facts. Wait for arrival before describing what is there. |
| What lasts | [Daily life](../../packages/core/src/components/scene/environment/live/life.node.test.ts), [shared plans](../../packages/core/src/components/scene/environment/live/plans.node.test.ts) and [visits](../../packages/core/src/components/scene/environment/live/visits.node.test.ts) cover relationships, competing outcomes, catch-up and rejection of forged progress. | Let the story system own its transitions. Replay confirmed outcomes rather than reconstructing history from dialogue. |
| Who remembers | [Ensemble tests](../../apps/web/src/ensemble/ensemble.node.test.ts) distinguish route progress, visitor notes, late responses and forgetting. [Hosted turn tests](../../apps/web/src/ensemble/hosted.node.test.ts) check a note about postcards and reject invented actions. | Keep personal notes out of shared object descriptions. Interrupt the gathering for a direct question, then resume from the last confirmed beat. |

## Local interaction contract

The reference implementation is the local [scene interaction service](../../packages/core/src/services/stage/sceneInteraction.ts) and its [contract tests](../../packages/core/src/services/stage/sceneInteraction.node.test.ts). A browser, game plugin or native client should implement the same rules before sharing a transport.

| Call | Meaning | Consumer rule |
| --- | --- | --- |
| `createSceneInteraction(readSceneId)` | Bind one local observer to the current scene and stage. | Keep the instance for the session. Never take the authoritative scene identity from a generated reply. |
| `observe()` | Read `companion.scene/1` with `sceneId`, `visit`, `revision`, `tracking`, `ready`, `busy`, `objects` and `commands`. | Render the offered verbs for the selected ID. Keep coordinate frames, raw geometry and notes local. A label alone gives no authority. |
| `request({ visit, revision, command })` | Submit one offered command against the observation it came from. Authored commands can include show, use, grab, place and stop. In a sensed room the only control in this interface is stop. | On `invalid` discard malformed input. On `stale` refresh and reselect. On `unavailable` explain the limit or offer another target. Never replay an old command automatically. |
| `accepted` | The stage accepted the request. | Wait for the matching [Director event](../../packages/engine/src/walk/director.ts) and refreshed state before saying it worked. The service does not itself deliver an asynchronous completion receipt. See [Director tests](../../packages/engine/src/walk/director.node.test.ts). |

Commands are opaque strings from the latest observation. The request must contain exactly those three keys. `stop` still requires a well-formed request but may interrupt using a previous revision while the director is ready. A successful request consumes the revision. Re-observe before selecting the next action.

The [agent tool registry](../../packages/agent/src/tools/toolRegistry.node.test.ts) advertises registered handlers. A future host could back a read-only `detect_objects` handler with this observation. Keep that separate from [spatial memory](../../packages/agent/src/memory/spatialMemory.node.test.ts), which remembers a position by label across sightings. Two chairs can share a label. Never use a remembered position or name as a current object ID or movement permission.

### Walk through the tape drive example

1. Observe the 1960s gallery. Resolve a pointer hit to the current exhibit ID. If two drives could match “that one,” highlight the candidates and ask which. If no control is offered, explain the exhibit without attempting a change.
2. On “start it,” check that the drive is inactive before selecting the offered toggle. A second toggle would switch a running drive off. Revalidate against the same visit and revision. A pending request warrants “I'll try,” never “It's running.”
3. The local director chooses the approach and operates the exhibit. A blocked route warrants a refusal. On success, verify the running state before giving the follow-up explanation. A user stop preempts the walk. Re-entering the gallery requires a fresh observation.
4. Repeat with a sensed cabinet in a real room. No control is offered to operate it. Tracking loss cancels spatial assumptions. Preserve ordinary conversation and local stop.

A local controller could dispatch the [museum drive](../../packages/core/src/components/scene/environment/scenes/museum.ts) this way, after the visitor explicitly requested the start. The [button vocabulary](../../packages/core/src/services/stage/stageCommands.node.test.ts) supplies the command.

```ts
const view = interaction.observe()
const tape = view.objects.find(object => object.id === 'tape' && object.pointed)
if (view.sceneId === 'museum-1960s' && tape?.active === false && view.commands.includes('use-tape')) {
  const result = interaction.request({ visit: view.visit, revision: view.revision, command: 'use-tape' })
  // Only an accepted request should now wait for a matching Director event.
  if (result.status !== 'accepted') refreshSelection()
}
```

The local test covers pointing, the walk, a single confirmed change and duplicate rejection at the real museum drive. Cross-engine replay remains a proposed end-to-end scenario. The local interface has no network binding. The [cast handler](../../functions/api/scene-turn.ts) constrains story turns separately from the [authenticated voice gateway](../../ops/june/edge/gateway.test.mjs). Neither is an authorization mechanism for controlling props. Keep any future plugin transport separate from model output, with a session-bound capability grant, request ID, deduplication, cancellation and a terminal result. On timeout, read back state before retrying.

## Common feature matrix

The rows below define acceptance scenarios. They are requirements for adapters, including ones that have yet to be built. Every adapter must be able to report that a capability is missing.

| Use case | Input and minimum scene evidence | Permitted effect and owner | What may persist | Failure or interruption test |
| --- | --- | --- | --- | --- |
| Museum lesson | Point and ask about an exhibit. Resolve room, object and running state. | Guide shows a prop or asks the director to start a demo. | Confirmed stop on a tour, by visitor | Switch decades mid-answer. The old tape drive stays untouched. |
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

- **First fixture.** Run the tape-drive scenario against a fake clock and a blocked route, then repeat with a scene change, tracking loss and two simultaneous users. Compare expected object IDs, allowed commands, refusal reason, final state and exactly one terminal result per action. Run the same transcript through each adapter.
- **Browser startup.** The [Bay 07 preload checks](../../apps/web/src/lib/bay07Preload.node.test.ts) cover the explicit `/?live=june&env=retrofutura` entrance. Compare fresh contexts with and without the hints. Expect one transfer each for the avatar, motion and room. Check request start, response end, avatar and room visibility, and usable input individually. Repeat with data saver and limited device memory. A resource finishing early does not establish that the scene is usable.
- **Performance.** Measure navigation start to the first interactive frame separately from the last voiced input sample to the first audible reply. Report recognition finalization, first model token, first speech bytes and playback onset on a shared monotonic timeline. Keep interrupted, missing and wrong-host turns visible. A fast speculative transcript or an earcon cannot end the timer.
- **Cold evidence.** Split a fresh browser profile, a restarted proxy, cold model and speech workers, and all components cold together from warm repeats. Record the route, model, worker readiness and sample count. For each target report median, p95, maximum and count at or above 2,000 ms. Require zero misses and zero failed turns for a claim that every measured turn met the target. An unverified serving host or unobserved cold layer leaves that cohort unverified.
- **Privacy.** Verify cancellation and local urgent handling with [live voice tests](../../scripts/rooms/liveVoice.test.mjs), worker identity with [guide tests](../../scripts/rooms/guide.test.mjs), and session limits with [gateway tests](../../ops/june/edge/gateway.test.mjs). Keep credentials, transcripts, account IDs, room coordinates, visitor notes and raw audio out of routine metrics. Store separately authorized demo recordings privately.
