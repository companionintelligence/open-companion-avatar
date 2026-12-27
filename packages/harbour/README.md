# OpenCompanion Harbour

This ES module brings the six Lantern Quay residents, a branching story and two animated workbenches to a host with Three.js 0.182 through 0.188. The host owns the renderer, scene, paths, input, interactions and time.

## Install

Install the packed archive next to the host's existing Three.js dependency. Copy the complete assets directory to a public URL, preserving filenames, the paired outfit files and CREDITS.txt. CI-Virtual-Home keeps the extracted code in `webgpu/vendor/opencompanion-harbour` and the assets in `webgpu/public/opencompanion`.

```sh
pnpm add ./opencompanion-harbour-0.1.0.tgz
mkdir -p public/opencompanion
cp -R node_modules/@opencompanion/harbour/assets/. public/opencompanion/
```

Use one shared Three.js instance for the renderer and the cast. If the host aliases `three` to `three/webgpu`, match only the bare package name so the add-on paths still resolve.

## Place the cast

```ts
import {
  createHarbourCast,
  HarbourLife,
  HANDOFF_SECONDS,
  converse,
} from "@opencompanion/harbour";

const life = new HarbourLife();
const cast = createHarbourCast(scene, "/opencompanion/");
const bench = cast.bench("reel", { x: 3, y: 0, z: -1, yaw: Math.PI / 2 });
await Promise.all([cast.load("rose"), cast.load("liv")]);
const [first, second] = bench.marks(0);
cast.pose("rose", first, 0);
cast.pose("liv", second, 0);

function duringExchange(elapsedSeconds: number) {
  const state = bench.pose("rose", "liv", elapsedSeconds);
  return state.ready && elapsedSeconds >= HANDOFF_SECONDS;
}

const answer = await converse(life, "rose", "How is the film going?", {
  hour: 10,
  place: "studio",
});
```

Use metres in the supplied parent frame, yaw in radians from +Z and time in seconds. During walking, pass the cumulative distance, a walking weight from 0 to 1 and optionally a gaze target and speaking flag. Load each actor before posing. Move the pair to their start marks, then call `bench.pose` for the duration of the transfer in place of their usual poses. Call `bench.reset()` for a second take. Use `'tin'` for the market scene. Call `cast.dispose()` when leaving.

## Story and privacy

Use `life.routine(id, hour)` for routing. Call `life.meet(a, b)` when neighbours meet. Present `life.story()` and apply `life.choose(index, witnesses)` once the host verifies an action. Pass only residents who saw the outcome. For a session without browser storage use `new HarbourLife(null)`. The default uses local storage where available. Use `life.memories(id)`, `life.correct`, `life.forget` and `life.reset()` for visitor controls.

`converse` can use an available browser language model or authored local replies. Passing an explicit same-origin `endpoint` opts into sending the question, location and that resident's memory context to a server. Obtain consent first. Keep any credentials on that server. It should accept a chat-completions POST and return `choices[0].message.content`. Cancel a conversation with an AbortSignal when the visitor leaves.

On a site accepted by `supportsHostedCast(location.origin)`, pass `{ hour, hosted: true }` only after the visitor agrees to send the question and selected resident's context to OpenCompanion. This includes scene state, up to four notes, six public recollections and two recent exchanges. No API key is needed in the client. Distinguish `source === 'hosted'` from `server` (same-origin endpoint), `browser` (on device) and `local` (written reply). See `src/visitor.node.test.ts` and `src/life.node.test.ts` for consent, recall, deletion and fallback tests.

## Build from the OpenCompanion workspace

Run the following from the installed source workspace.

```sh
pnpm exec vitest run packages/harbour/src packages/core/src/components/scene/environment/live/contactRig.node.test.ts
cd packages/harbour
node build.mjs
npm pack --ignore-scripts
```

The build checks the TypeScript API, emits declarations and bundles the existing scene, motion and contact code. See `src/actors.node.test.ts` for bench transforms and cleanup, `src/life.node.test.ts` for persistence, dialogue and story cases and `contactRig.node.test.ts` for hand pose and gesture loading checks.

Code is licensed under PolyForm Noncommercial 1.0.0. Keep LICENSE with the distribution. The avatar and gesture files retain their own notices in CREDITS.txt.
