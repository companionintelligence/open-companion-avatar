# Checking imported and generated motion

## Bring in a performance from video

In **Motion → Import motion**, choose **Load performance video**. Use a continuous shot of one performer, with a fixed camera and both feet visible. Choose a browser-decodable MP4, WebM or MOV lasting 1–20 seconds, up to 80 MB. Use a clip you have permission to animate. [File controls](../packages/core/src/components/studio/MotionFiles.tsx) · [Decoder and cancellation tests](../packages/core/src/components/studio/videoMotion.node.test.ts)

The [body tracker](../packages/core/src/components/studio/videoMotion.ts) reads the muted video locally with the bundled CPU pose model. It builds a 22-joint take at 20 Hz. The body take contains movement and tracking counts. It excludes the source pictures, audio and file name. Use a separate finger clip for detailed hand motion. [Motion import and layering](../packages/core/src/components/studio/MotionFiles.tsx) · [Numeric motion tests](../packages/core/src/components/studio/humanMotion.node.test.ts)

Check the number of tracked frames. A short miss can be filled from nearby poses. The tracker rejects more than six consecutive missing samples or less than 80% usable coverage. Try a clearer recording if the subject disappears, the shot cuts or another person enters the frame. **Cancel tracking** releases the decoder. [Video motion tests](../packages/core/src/components/studio/videoMotion.node.test.ts)

Try raising your left arm, looking left and stepping sideways. Watch the anatomical left arm in the preview, then open **Download animated GLB** in a viewer with a fixed camera to inspect travel. The centered preview and travelling clip share the take. [Preview and export controls](../packages/core/src/components/studio/GenerateMotion.tsx) · [Motion transfer tests](../packages/core/src/components/studio/videoMotion.node.test.ts)

### Check timing and motion transfer

Run these tests from the workspace root.

```sh
pnpm exec vitest run packages/core/src/components/studio/videoMotion.node.test.ts packages/core/src/components/studio/humanMotion.node.test.ts packages/core/src/components/studio/capture.node.test.ts --maxWorkers=1
```

The [video tests](../packages/core/src/components/studio/videoMotion.node.test.ts) construct known landmark trajectories without storing a person's recording.

| Check | Expected result |
| --- | --- |
| Decoder clock | A 7.76 second source gives 155 samples and a 7.75 second take. Cancelling after the third sample stops further reads. |
| Gesture, head and travel | The left hand rises above the shoulder on both starter bodies and a reloaded synthetic scan. The take retains the head turn, about 45 cm of lateral travel and three seconds of timing through a three-frame tracking gap. |
| Full revolution | A noisy rotation completes a full turn after smoothing. Faster limbs use a shorter averaging window. |
| Floor contact | Both the ankle and hip must rise for a measured jump. A drifting floor and a brief ankle detection error alone keep the avatar grounded. |

### Verify your own video in Chromium

Record one turn in each direction and export a rigged Studio body. With Playwright Chromium installed, run the [local verifier](../scripts/verify-avatar-video-motion.mjs) from the workspace root. For a different Chromium installation, add `--chromium /path/to/chromium`.

```sh
node scripts/verify-avatar-video-motion.mjs --rig /private/body.glb /private/left.webm /private/right.webm
```

The [verifier](../scripts/verify-avatar-video-motion.mjs) intercepts browser requests and serves the bundled tracker from local files. It uses no dev server. It skips texture decoding, retargets the motion and reopens an animated GLB entirely in memory. Each output line gives aggregate measurements for one clip in argument order. A failed clip produces a nonzero exit status.

- Compare `modelYawDeg` with `glbYawDeg`. Each sums signed hip angle changes every 50 ms, so a full revolution should measure close to +360° or −360° even when the first and last frames face the same way. [Turn measurement](../packages/core/src/components/studio/trajectory.ts)
- Check `durationSeconds` against `frames / 20` and inspect `maxUpperArmErrorDeg`. This angle compares the shoulder-to-elbow direction on the reloaded rig with the filtered tracker output. An independent motion reference is needed to evaluate pose-estimation accuracy. [GLB round-trip test](../packages/core/src/components/studio/videoMotion.node.test.ts)
- Inspect `maxContactErrorMm` when `contactFrames` is positive. It measures the largest absolute distance of the lowest skinned foot or shoe vertex from the floor during estimated contact. It does not measure horizontal sliding or verify each foot independently. [Playback measurements](../scripts/verify-avatar-video-motion.mjs)

One camera gives limited depth information. The [video converter](../packages/core/src/components/studio/videoMotion.ts) normalizes leg length, estimates lateral travel from hip position and estimates approach from changes in projected body size. Camera motion, zoom, occlusion, motion blur and loose clothing can move the estimated root or cause foot sliding. Inspect fast actions and low jumps. A fixed camera and an uncluttered view of the hands and feet help most.

### Check facial detection and export

Use a Studio GLB with named facial controls and a recording with one face visible throughout. Add `--face` to run [facial capture and animation](../packages/core/src/components/studio/faceTake.ts) in place of body tracking.

```sh
node scripts/verify-avatar-video-motion.mjs --face --rig /private/avatar.glb /private/front.webm
```

The [local verifier](../scripts/verify-avatar-video-motion.mjs) counts observed and repaired frames, then compares captured weights with the reloaded GLB at 20 Hz. It checks each compatible named control on every mesh that provides it, including separate eye meshes when present. `namedControls` counts distinct names. `meshControls` counts each occurrence across meshes. Missing tracks, lost names or a maximum absolute weight error above 0.0001 fail the check.

A neutral clip tests detection and export only. Evaluating expression accuracy requires an independent reference for the actual timing and strength of blinks, gaze changes and mouth movements. The [facial timing tests](../packages/core/src/components/studio/faceTake.node.test.ts) use synthetic control values to check playback and short gaps.

## Check motion generated from text

Use the [Studio motion tests](../packages/core/src/components/studio/motion.node.test.ts), [circular path tests](../packages/core/src/components/studio/motionArc.node.test.ts) and [jump tests](../packages/core/src/components/studio/motionJump.node.test.ts) with the local generator and its bundled weights. Run this from the workspace root.

```sh
pnpm exec vitest run packages/core/src/components/studio/motion.node.test.ts packages/core/src/components/studio/motionArc.node.test.ts packages/core/src/components/studio/motionJump.node.test.ts --maxWorkers=1
```

## Try a measured walk

In Motion, enter this prompt and generate a take.

> Walk 4 steps forward 1.5 m, right foot first while giving a left thumbs up for 3s then take 2 steps back 50 cm, left foot first for 2s then march 4 steps in place, right foot first for 2s then stand still for 1s

The test **locks the support foot through counted travel, reverse, marching and stopping in a reopened GLB** uses seed 337. It checks both starter bodies at different heights and a synthetic scan with asymmetric knees. For the scan it writes a binary glTF animation, opens it again and plays the reloaded tracks. The reference points are relative to the starting hips and facing. Left and right belong to the avatar.

| Time | Foot lifts in order | Forward position at the end |
| --- | --- | --- |
| 0–3 s | Right, left, right, left | 1.50 m |
| 3–5 s | Left, right | 1.00 m |
| 5–7 s | Right, left, right, left | 1.00 m |
| 7–8 s | Still | 1.00 m |

The same test counts an ankle rising more than 34 mm above rest. Peak lift must exceed 50 mm for walking and 140 mm for marching. At 40 samples per second it checks the horizontal motion of each supporting ankle and toe against a 3 mm limit. The scan check includes the positions and heights of skinned sole vertices. It also checks that the left thumb points up during the first walk and that the reopened clip lasts eight seconds.

For a manual travel check, open the downloaded animation in a scene with a fixed camera. The Studio preview stays centered. See **generates novel text-conditioned motion locally and maps the same take to either rig** in the [assembly tests](../packages/core/src/components/studio/assemble.node.test.ts).

## Check direction and pace

> Take four steps to the left for 2s then turn right 90 degrees in four steps for 2s then walk forward four steps at 0.5 m/s for 3s

The test **places lateral steps and a counted turn before travelling at the requested speed** uses seed 721 and reopens a second synthetic GLB. Four sideways footfalls move the avatar 0.60 m left. The right turn keeps the hips over that endpoint. The next four steps cover 1.50 m in the new forward direction. Here 0.5 m/s is the average over three seconds, including acceleration and stopping.

The test **checks footfall timing, stride length and travel independently of hand gestures** covers these examples.

| Prompt | Expected plan |
| --- | --- |
| Walk 4 steps at 80 steps per minute, right foot first | 3 s, right foot first |
| Walk 2 metres forward at 0.4 m/s | 5 s |
| Walk at 120 steps per minute for 3s | 6 steps |
| Walk four steps over 1.5 m starting with the right foot for 3s | 1.50 m forward |

For a faster walk, try “Walk forward two metres in four steps at 120 steps per minute, left foot first”. The test **pairs an explicit footfall cadence with a two-metre walk without losing support between keys** checks a two-second exported animation. It samples the supporting toe at 60 Hz and verifies less than 3 mm of horizontal travel in each support interval.

Each lift and landing counts as one step, including the last foot returning level with the other. Use even counts and lead with the travel side for lateral movements and turns. Requests with too little time, excessive stride length or conflicting rates raise a planning error. See **checks footfall timing, stride length and travel independently of hand gestures** and **places lateral steps and a counted turn before travelling at the requested speed**.

## Check running and jogging

> Run 8 steps forward 6 m, right foot first for 3s then turn left 90 degrees in 4 steps for 2s then jog forward 6 steps at 1.5 m/s, left foot first for 3s then stand still for 1s

The [motion test](../packages/core/src/components/studio/motion.node.test.ts) **runs and jogs with measured flight, support and opposite arm swings through GLB playback** uses seed 135. It plays the generated motion on both starter rigs and exports and reloads the synthetic scan. The expected sequence lasts nine seconds.

| Time | Movement | Expected check |
| --- | --- | --- |
| 0–3 s | Run forward | 8 alternating landings starting on the right, 7 airborne intervals, 6 m of travel |
| 3–5 s | Turn left | 4 steps, 90° change of heading |
| 5–8 s | Jog forward | 6 alternating landings starting on the left, 5 airborne intervals, 4.5 m of travel |
| 8–9 s | Stand still | Finish 6 m forward and 4.5 m left of the start |

The test counts flight when the lowest skinned point rises over 9 mm. It checks the sampled heights against a parabolic arc and measures horizontal drift of the supporting ankle and toe at 40 Hz against a 4 mm limit. At each landing after flight, the opposite wrist must lead by more than 10 cm along the direction of travel. The closing foot lands while the other stays down. The test also compares model candidates with identical joint paths but opposite contact timing.

> Jog in place at 180 steps per minute while giving a left thumbs up for 2s then run 5 m at 9 km/h for 2s

The test **jogs in place at a requested cadence while gesturing, then runs at a metric speed** checks five flights during the two-second stationary jog, the upward direction of the left thumb, and a final 5 m displacement after the run. The test **reserves time for running support and excludes obstacles and stair prompts** checks speed and duration parsing, including mph and km/h. For a pivot between two runs, put the turn in a separate action with “then”. Stairs, obstacles and sideways runs remain outside these constraints.

For a rounding check, **preserves every running flight when a touchdown rounds up from half a frame** exercises each permitted combination of clip length and step count. For example, landing seven of fourteen in a 3.8 second run falls halfway between frames 37 and 38. Frame 37 must still show flight.

## Follow a bend and leave it facing forward

> Walk a 90 degree arc left with a 2 m radius in 8 steps while giving a right thumbs up for 4s then jog a 180 degree arc right with a 1.5 m radius in 10 steps for 4s then walk forward 50 cm in 2 steps for 1.5s

The [circular path test](../packages/core/src/components/studio/motionArc.node.test.ts) **walks a left quarter circle, jogs a right semicircle and leaves on the tangent** uses seed 792 on both starter rigs and a synthetic scan. It reloads the scan animation from a GLB. Measure all positions relative to the initial hips and facing.

| Time | Movement | Left of start | Forward of start | Final facing |
| --- | --- | --- | --- | --- |
| 0–4 s | Walk 8 steps with the right thumb up | 2 m | 2 m | Left |
| 4–8 s | Jog 10 steps with 9 airborne intervals | 2 m | 5 m | Right |
| 8–9.5 s | Walk 2 steps | 1.5 m | 5 m | Right |

The test samples both bends at 40 Hz. It requires the hips to stay within 15 mm of the requested radius and the heading to stay within 0.002 radians of the tangent. It checks horizontal motion of the supporting ankle and toe against a 4 mm limit per stance.

For a full lap, try the prompt from **runs a clockwise loop and prefers the full path to a stationary spin**.

> Run clockwise around a circle with a radius of 2 meters in 16 steps for 6s then walk forward 1 m in 3 steps for 2s

That test measures the 12.57 m path, inward lean, return to the starting point and forward exit. It also compares two candidates with the same rotation and endpoints. The model candidate that travels around the circle must score higher than one that only spins in place.

Use a radius, diameter or explicit distance along an arc. The test **distinguishes arc length, chord, radius and lead foot** checks that “jog a clockwise semicircle with a 3 m diameter at 1.5 m/s” takes 3.1 seconds on the generator’s 0.1 second clock. It also checks that “walk 3 meters along a 90-degree arc to the right” yields a radius of about 1.91 m. For tighter curves, give the avatar more steps. The planner requires at least 50 cm of radius.

## Keep facing the center or face away

> Walk a clockwise quarter circle with a 1.5 m radius facing the center in 10 steps for 4s then walk a counterclockwise quarter circle with a 1.5 m radius facing outward in 10 steps for 4s

The test **sidesteps on successive arcs facing toward and away from their centers** checks an exported and reloaded scan. The hips stay within 3 mm of the requested radius. The avatar faces the center through the first bend and away from the next center through the second bend. It takes ten alternating steps starting on the left in each bend. The supporting toe must stay within 4 mm of its landing point, including between animation keys. Use even step counts for these sideways walks. The planner test **distinguishes arc length, chord, radius and lead foot** checks that inward runs and odd counts on sideways walks raise an error.

## Jump a measured distance and turn in the air

> Jump forward 80 cm and 25 cm high twice for 3s then jump 60 cm to the right and 20 cm high while turning left 90 degrees for 2s then walk forward 1 m in 3 steps for 2s

The [jump test](../packages/core/src/components/studio/motionJump.node.test.ts) **launches twice, rotates only in flight and walks out in the new direction** uses seed 284. It plays both starter bodies and reloads a synthetic scan from a GLB. Each distance is relative to the starting hips and facing.

| Time | Action | Position at the end | Final facing |
| --- | --- | --- | --- |
| 0–3 s | Two forward jumps, each 80 cm long and 25 cm high | 1.6 m forward | Forward |
| 3–5 s | Jump 60 cm right and 20 cm high with a left quarter turn | 60 cm right and 1.6 m forward | Left |
| 5–7 s | Walk 1 m in three steps | 40 cm left and 1.6 m forward | Left |

At the third apex the hips must have turned 45°. The test checks the landing direction, the forward arm drive and backswing, constant horizontal speed around each apex and the timing of travel in candidate scoring. The soles must follow a parabola under 9.81 m/s² to within 2 mm at the 20 Hz animation keys.

The test checks horizontal drift during support at 40 Hz. It allows 4 mm at the ankle and toe joints. It separately tracks skin vertices within 1 mm of the initial floor. Their horizontal limits are 4 mm on the synthetic scan and 10 mm on the starter shoes, which can flex as the knees bend. The clearance check applies at the exported keys. Interpolation between keys can briefly put the sole below the floor.

The test **separates horizontal travel from shoe height, hand side and turn direction** covers these phrasings.

| Prompt | Expected plan |
| --- | --- |
| Jump forward 50 cm | 50 cm forward with 20 cm default clearance |
| Jump twice to the left 1 metre in total | 50 cm left per jump |
| Jump twenty cm high, 40 cm left and 30 cm back | 50 cm of diagonal travel with 20 cm clearance |
| Jump two feet backwards and one foot high | 60.96 cm backward with 30.48 cm clearance |

Give the height with “high”, “up” or “clearance”. The same test checks that short durations, excessive travel and oversized turns raise planning errors. The measured jump controls cover two-foot launches on level ground. Running launches, single-leg jumps and jumping over or onto an object remain free-form.

## Repeat turns and use the new facing

> Jump forward 60 cm and 25 cm high four times while turning right 90 degrees each time for 6s then walk forward 50 cm in two steps for 1.5s

The test **turns 90 degrees on every jump and closes a four-sided route before walking away** checks every corner in a reloaded scan. Each landing sets the forward direction for the following jump. The fourth landing returns to the start and the walk ends 50 cm forward.

> Jump 30 cm high while turning right 180 degrees for 2s then jump diagonally back left 50 cm and 15 cm high while giving a right thumbs up for 2s then stand still for 1s

The test **lands a half turn and travels diagonally relative to the new heading while gesturing** checks a clockwise half turn in place, a right thumbs up at the second apex and a stationary finish. The 50 cm diagonal ends about 35.4 cm right and 35.4 cm forward relative to the original facing.

These checks cover level ground and the poses sampled in the tests. They do not establish a contact bound on arbitrary scans, uneven surfaces, imported animations or free-form actions.
