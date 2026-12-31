# June and the shared facial controls

## Try it offline

Generate the [local preview](../apps/web/qa/face-studio/build.mjs) from this checkout. Use a new output path outside the repository. The generated file contains June's mesh and textures and inherits the relevant [asset terms](../NOTICE.md). Keep the file private.

```sh
node apps/web/qa/face-studio/build.mjs "$HOME/June-controls.html"
node apps/web/qa/face-studio/check.mjs "$HOME/June-controls.html"
```

Open the file in a WebGL 2 browser. Choose **Question**, press **Play** and rotate June with the pointer. Filter by **Brows** or search for a channel. Editing a slider freezes the current frame into a new two-second pose. **Export JSONL** saves the current track. **Open track** validates a file before replacing the current selection. Imported clips can contain several phrases. Select a phrase to scrub it. Only the face weights are stored. The [browser test](../apps/web/qa/face-studio/check.mjs) checks a unilateral blink, validation failure, two phrases, release, offline operation and narrow layout.

## Drive an actor

Use one receiver per actor. Feed one UTF-8 JSON object at a time on the render or game thread. Use one object per line in a file. Keep the audio, phrase start times and identity in the host. Schedule by **played audio**, including any pauses, rather than packet arrival. A host playing 48 kHz audio divides its played sample count by two and rounds down.

```jsonl
{"schema":"ci.face.v1","generation":1,"sample":0,"state":"pose","weights":{"browInnerUp":0.28,"browOuterUpRight":0.31}}
{"schema":"ci.face.v1","generation":1,"sample":4800,"state":"pose","weights":{"cheekSquintLeft":0.21,"cheekSquintRight":0.19}}
{"schema":"ci.face.v1","generation":1,"sample":12000,"state":"stop","weights":{}}
```

The first pose lifts the brow. At 200 ms the cheeks take over and the brows return to the native animation. At 500 ms the overlay ends. The [ordered fixture](../packages/engine/src/face/conformance.json) and [receiver tests](../packages/engine/src/face/FaceFrameReceiver.node.test.ts) specify the contract.

| Field | Required behavior |
| --- | --- |
| schema | Exactly `ci.face.v1`. All five fields must be present, with no extras. |
| generation | Integer 1 through 2147483647. Advance on each new phrase or replacement. Reject older generations. |
| sample | Integer 0 through 2147483647 relative to that generation at 24 kHz. Poses strictly advance. |
| state | `pose` replaces the overlay. Omitted channels release. `stop` accepts the last sample or later and permanently retires that generation. An initial stop is valid. |
| weights | An object with a case-sensitive subset of the [52 names](../packages/engine/src/face/regions.ts). Each value is a finite number between zero and one. A stop requires an empty object. |

On interruption flush the host audio queue and retire the current generation, even when the first pose has yet to play. Reset a session only after disconnecting old producers. Keep each channel name unique in JSON. Never address a renderer by morph index across models. A valid frame can contain channels absent from the displayed asset. The 52 controls describe an interface, and a restricted rig may express fewer.

## Web and WebXR

```ts
import { FaceFrameReceiver, FaceTrackPlayer } from '@ci-avatar/engine/face'

const receiver = new FaceFrameReceiver()
const player = new FaceTrackPlayer(jsonl.trim().split(/\r?\n/), receiver)
// Supply receiver to <AvatarModel faceFrames={receiver} />.
// Before its render callback, while the phrase is actually playing
player.advance(generation, Math.floor(playedSeconds * 24000))
// On barge-in
player.cancel()
```

For live data, call `receiver.accept(frame)` when due. For custom renderers call `receiver.publish(compositor)` between `begin()` and `applyTo()` every frame. The [player tests](../packages/engine/src/face/FaceTrackPlayer.node.test.ts) cover late frames, skipping, cancellation and atomic import. Create a new player and receiver to rewind.

[June's speech layer](../packages/core/src/services/face/junePerformance.node.test.ts) follows voiced syllables or word spans. Live audio without a schedule uses the output energy envelope. The [expression curves](../packages/engine/src/face/juneExpression.node.test.ts) lead an accent with the brows and follow it with the cheeks. A question adds a late lift. The automatic layer honors reduced motion and the avatar's emote and animation switches. Set `expressive={false}` to isolate speech and normal facial dynamics. External overlays remain explicit host input. Honor the visitor's motion preference in the host as well.

## Native hosts

| Host | How to apply the same frame | Checks in the companion project |
| --- | --- | --- |
| Unity | Call `rig.Expressions.TryApply(json)` on the main thread. Use `Stop()` on interruption and `ResetSession()` for a new source. | `AvatarFacePlayerTests` and `FaceFrameReceiverTests` cover mesh weights, scale, restore and the ordered fixture. |
| Unreal | In Blueprint call **Apply Face Frame** on the museum subsystem or Companion Face component. Stop on interruption. Use **Reset Face Frames** for a new source. | `CICompanion.FaceFrames`, `Companion.Museum.SpeechPose` and `MetaHumanLocalLLM.Backend.LiveLinkFaceSource` cover speech, mesh restoration, mapping and Live Link. |

Native automatic accents follow the local speech driver. For matched timing use the same external track and played-audio timestamps on each platform. The host keeps ownership of visemes, eye closure, body motion and scene actions. An external facial track does not generate speech, animate a video stream or supply absent morph targets.

## Private voice sessions

The Strix Halo [session tests](../scripts/strix-halo/session.check.mjs) cover a private rig client sending `{"op":"boot","name":"june"}` to the existing presenter socket. The server responds with `renderer: "rig"` on reservation and supplies timed PCM. It excludes the portrait worker. The existing Sasha interface remains separate. See [verified Hub preparation](../scripts/strix-halo/STARTUP.md) for the optional readiness probe. Log the time spent preparing the service separately from visitor speech end to the first audible reply.
