# Two-person object interactions

## Playing a scene

Open a world and select **Live cast → Watch the handoff**. The standalone version uses authored dialogue, device speech when available, and captions. It can replay without a language model. **Stop scene** interrupts either actor. Close the preview to return to the world. This mode leaves the saved journey alone. See the [standalone and interruption tests](../apps/web/src/ensemble/ensemble.node.test.ts).

During a live session, open **Show story** if the controls are folded. Select **Watch at** the listed destination or **Watch the handoff** on arrival. You can also say “Show me the handoff” or ask the pair to pass a specific object, such as the bean tin in the kitchen. The headset menu uses the same action. An automatic audience can follow the cast to the work area, and an encounter can lead into the scene after a guest decision. A performance cannot choose the next plot branch for the visitor. See the [field work tests](../apps/web/src/ensemble/ensemble.node.test.ts).

## Choreography

- [Story coverage](../packages/core/src/components/scene/environment/live/exchangeStories.node.test.ts) checks the 21 scripts. Each has a named prop and door. The resident and local guest alternate four lines. For instance, Liv and Nadia cue the harbour bell without broadcasting a private laugh.
- [Contact and route tests](../packages/core/src/components/scene/environment/live/exchangeMotion.node.test.ts) follow both actors on the actual floor at three scales. The pair approach from their current positions, open the storage door, lift the object, share its weight, look it over, set it down, close the door and walk back. The shared grip lasts until the receiving hand closes. Speech can extend a hold. A blocked route can cancel the scene.
- [Geometry checks](../packages/core/src/components/scene/environment/live/exchangeKit.node.test.ts) use transformed mesh vertices. The four constructions are a cupboard, a locker, a case and a hatch. The object rests on the worktop after a completed exchange. The next replay starts from the shelf. These are storage doors at the field destination. Building entrances and free-form inventory are outside this interaction.
- [Rig checks](../packages/core/src/components/scene/environment/live/contactRig.node.test.ts) verify arm lengths, pose restoration and the bundled left and right [Handcraft](../NOTICE.md#live-cast-hand-gestures) finger curves. Pinch, cup, handle and supporting grips depend on the item. Hands follow targets on one moving object or its door handle. The interaction design draws on [COSMI](https://ptrvilya.github.io/cosmi/). Playback uses authored movement and inverse kinematics in Three.js, with no COSMI model or weights.

Run the focused checks from the repository root.

```sh
pnpm exec vitest run apps/web/src/ensemble/ensemble.node.test.ts \
  packages/core/src/components/scene/environment/live/{contactRig,exchangeStories,exchangeKit,exchangeMotion}.node.test.ts
```
