# Gallery scene review

Use **Gallery → Scenes** to choose a collection. All 38 scene titles below open in Open Companion.
The last column of each table proposes one change to try.

| Collection | What opens | First improvement to try |
| --- | --- | --- |
| [Open Companion](https://opencompanion.org/?gallery=scenes) | 21 scenes with the companion in this app | Let visitors answer the skiff in Tidewatch. The reply should be visible with the sound off. |
| [Locus](https://opencompanion.org/?gallery=locus) | 17 visits with an avatar, a story and a signal lamp | Give the lighthouse a view from shore so visitors can see where the beam lands. |

[Gallery navigation tests](../packages/core/src/components/gallery/Gallery.dom.test.tsx) check the collection, room and browser history.
[Catalog tests](../packages/core/src/components/gallery/galleryContent.node.test.ts) check the table links and card artwork.
The [scene guide](SCENES.md) covers the controls and hosts available in Open Companion.

## Open Companion

The story titles come from the [cast scripts](https://github.com/companionintelligence/open-companion-avatar/blob/7bc79df4d7ac6d751c777e2969e7c6acce96d643/packages/core/src/components/scene/environment/live/exchangeStories.ts).

### Interactive worlds

| Scene | Story | Existing story or interaction | Suggested improvement |
| --- | --- | --- | --- |
| [Cinder Gate](https://opencompanion.org/?env=cinder-gate) | A fold for the journey home | Bea recognises her father’s fold on a nine-year-old letter. | Let visitors turn the envelope under the lantern. Match the hidden fold to a mark on the dial to open the gate. |
| [Tidewatch](https://opencompanion.org/?env=tidewatch) | The green buoy’s wink | Iona and Kit relight the storm pier’s signal. | Let the visitor repeat two quick flashes and one slow one. Mirror the rhythm in captions and have the skiff flash back. |
| [Aurora Post](https://opencompanion.org/?env=aurora-post) | The fourth glint | A hand-cut prism splits the light into three beams. The pair count four glints. | Trace each beam on the ice and let visitors tilt the prism to find the fourth reflection. |
| [Storm Orchard](https://opencompanion.org/?env=storm-orchard) | A turn for Gran | Gran’s spindle powers the generator at the mill. | Light the pear trees one by one as the crank turns. Let a visitor follow the lights to Gran’s chair. |
| [Star Ferry](https://opencompanion.org/?env=star-ferry) | A rhythm in orbit | The beacon has one jump left and two ships share a call sign. | Let the visitor replay the recorder’s pulse pattern and match the reply before spending the charge. |

### Computer history

| Scene | Story | Existing story or interaction | Suggested improvement |
| --- | --- | --- | --- |
| [1960s · Payroll room](https://opencompanion.org/?env=museum-1960s) | A clerk’s signature | June traces a time card to a printed pay slip. A shift is missing. | Line up the hours on the carbon copy and the pay slip. Let visitors flag the discrepancy while wages stay covered. |
| [1970s · Big and small](https://opencompanion.org/?env=museum-1970s) | Room on the last bus | June compares the Cray with the Altair kit. The cast passes a school bus key. | Give both machines the same seat-count problem. Show the visitor how to read the answer from the Altair’s lamps. |
| [1980s · Pixels and sound](https://opencompanion.org/?env=museum-1980s) | A wink in the credits | The Amiga plays a demo. A joke is hidden in the title reel. | Add a frame-step control so visitors can find the wink in the credits and replay it at full speed. |
| [1990s · Going online](https://opencompanion.org/?env=museum-1990s) | The class outbox | A science club disk turns up among the maths files. June explains dial-up. | Let visitors open the class message offline, then choose when to connect. Mark the moment the phone line becomes busy. |

### Other scenes

| Scene | Story | Existing story or interaction | Suggested improvement |
| --- | --- | --- | --- |
| [Night shift](https://opencompanion.org/?env=retrofutura) | A key with two shifts | June runs payroll in Bay 07. A dispatch key appears twice in the log. | Show both shift entries on the green screen and let visitors compare their bay numbers before reporting a duplicate. |
| [Kitchen](https://opencompanion.org/?env=kitchen) | The beans we owe | Maya makes bean soup. The tin is a ladle short. | Let visitors choose lentils or stale bread to stretch supper. Change the pot and Maya’s next line to reflect the choice. |
| [Workshop](https://opencompanion.org/?env=workshop) | The race to the side gate | Theo spins a bicycle wheel beside a gauge. | Add a close view of the gap at the rim and a slow spin. Ask visitors to stop the wheel where it wobbles most. |
| [Observatory](https://opencompanion.org/?env=observatory) | A feather on the slide | Iris demonstrates the telescope drive. Two exposures catch an owl. | Let visitors slide one exposure over the other and distinguish the moving owl from the tracked stars. |
| [Record shop](https://opencompanion.org/?env=record-shop) | Ten seconds off air | The broadcast reel includes a private laugh and a harbour bell. | Let visitors mark the bell on a waveform and preview the broadcast cut. Keep the laugh out of the public version. |
| [Old gate](https://opencompanion.org/?env=old-gate) | The mason’s shorthand | Arthur’s gate has a family connection through a mason’s swallow mark. | Let visitors align the rubbing with the broken column. Reveal the matching mark on the gate as the fire bowls light. |
| [Frozen lake](https://opencompanion.org/?env=northern-lights) | The first post out | Ruby wakes the aurora above the ice. A trail lantern is meant for the early post. | Offer a camera view with adjustable exposure so the visitor can frame both the lantern trail and the aurora. |
| [Star deck](https://opencompanion.org/?env=star-deck) | A passenger in glass | Oscar’s deck has a jump control. The cast tends a sprout in a vial. | Let visitors secure the vial before a jump and inspect the roots afterward. Offer a still view for motion sensitivity. |
| [Concert stage](https://opencompanion.org/?env=concert-stage) | One beat of darkness | Simon’s count-in lamp cues a pause before the show. | Rehearse with the lamp alone. Let the visitor cue the stage lights after the pause, with sparks separately enabled. |
| [Machine room](https://opencompanion.org/?env=datacenter-1970s) | The bent corner | A bent corner turns up on payroll cards in the computer collection. | Add a magnified view of two card corners and let visitors sort the stack before checking the totals. |
| [Gaussian workshop](https://opencompanion.org/?env=gaussian-workshop) | A feather in the grain | A scanned oak offcut bears a practice cut. The workshop uses Gaussian splats. | Offer two fixed views under raking light. Ask visitors to spot which scratch stays in the wood as the viewpoint changes. |
| [Studio](https://opencompanion.org/?env=none) | The extra beat | A silent film reel catches a wave one beat after the cut. | Add a replay with a visible count. Let the visitor cue the wave and compare the two takes against the plain backdrop. |

### Route and content checks

- The [scene registry](https://github.com/companionintelligence/open-companion-avatar/blob/7bc79df4d7ac6d751c777e2969e7c6acce96d643/packages/core/src/components/scene/environment/scenes/index.ts) and [gallery groups](https://github.com/companionintelligence/open-companion-avatar/blob/7bc79df4d7ac6d751c777e2969e7c6acce96d643/packages/core/src/components/gallery/ScenesSection.tsx) define five interactive worlds, four museum stops and twelve other scenes.
- [Scene selection](https://github.com/companionintelligence/open-companion-avatar/blob/7bc79df4d7ac6d751c777e2969e7c6acce96d643/packages/core/src/components/scene/environment/scenes/scenes.node.test.ts) uses `?env=`. The links omit `&gallery=scenes` to leave the picker closed. [Studio](https://github.com/companionintelligence/open-companion-avatar/blob/7bc79df4d7ac6d751c777e2969e7c6acce96d643/packages/core/src/components/scene/environment/scenes/studio.ts) uses the literal ID `none`.
- In a Chromium smoke check, all 21 thumbnails decoded and all 21 direct links returned HTTP 200. Nineteen scene headings identified their destinations. Machine room and Studio shared the heading “Companion Avatar” and each selected the correct gallery card. This check covered routing and thumbnails only.

## Locus

The [17 featured presets](https://github.com/EnterLocus/locus-web/blob/c0ca79f48b2f8fe45d2f802dbf197a0d2741ae36/src/core/scenes.json) combine 12 rooms and 10 views. The [scene resolver](https://github.com/EnterLocus/locus-web/blob/c0ca79f48b2f8fe45d2f802dbf197a0d2741ae36/src/core/scenes.ts) also handles older bookmarks and personal saves. Only featured presets appear below.

Choose a title to visit with an avatar. Try the two lines beside it, then say “Turn on the signal”. The [visit tests](../packages/core/src/components/scene/environment/locus/visit.node.test.ts) exercise the walks, story answers and lamp in each scene.

For free conversation, choose **Live AI** on the tour panel before entering VR. The [guide tests](../packages/core/src/components/scene/environment/locus/personas.node.test.ts) check each companion and scene objective. The [hosted dialogue tests](../apps/web/src/ensemble/locus.node.test.ts) check the context sent to Cloudflare Workers AI, including the current signal, story progress, the visitor’s message, up to four notes and six recent exchanges. Each featured story question below has a fixed answer and a follow-up invitation. [Saving history](../packages/core/src/services/llm/locusChat.dom.test.ts) in this browser is optional. Enable **Remember our conversation** to [resume a saved visit](SCENES.md#returning-to-a-story), or choose **Forget conversation** to clear it.


**Original** opens the same preset on web.enterlocus.com. The observations and suggestions refer to that viewer, which uses its own starting camera. We checked its opening frames in desktop Chromium at 880 × 550 with sound off, matching the room and view IDs and waiting for the loading cover to fade.

| Visit | Ask your companion | Original opening view | Suggested improvement |
| --- | --- | --- | --- |
| [Ocean Line](https://opencompanion.org/?locus=ocean-line) · [Original](https://web.enterlocus.com/?scene=ocean-line) | “Show me the rails” · “Why does your sister take the ferry?” | The Shiokaze cab looks down submerged rails toward a mountain. Brass gauges sit just above the controls. | Let the cab bell mark a passing boat. Add a matching tick on the Ride timeline so visitors can replay the crossing with sound off. |
| [Crescent Shore](https://opencompanion.org/?locus=crescent-shore) · [Original](https://web.enterlocus.com/?scene=crescent-shore) | “Show me the sea stacks” · “What does your nephew see?” | A chair and bright lantern fill the foreground on Horizon Atelier’s deck. Surf breaks by the offshore rocks. | Dim the lantern in daylight and bring it up at dusk. Check that the wave crest still draws the eye from the lounge seat. |
| [Atrium at Dusk](https://opencompanion.org/?locus=atrium-clouds) · [Original](https://web.enterlocus.com/?scene=atrium-clouds) | “Show me the window desk” · “Why paint the same sunset twice?” | Atrium Loft’s tall windows frame the sun over the cloud sea. The window desk is bare and the wall beside it is empty. | Place a sketch of the skyline on the desk and its finished print on the wall. Make the desk seat the best place to compare them. |
| [Hanabi by the Sea](https://opencompanion.org/?locus=fireworks) · [Original](https://web.enterlocus.com/?scene=fireworks) | “Show me the fireworks” · “Who’s on the fishing boat?” | Fireworks fill the sky above Hilltop Villa. The lower launch trails reach the toolbar at the waterline. | Tilt the opening camera slightly down so the launches clear the toolbar. Check both the opening burst and the finale. |
| [Totality Above the Clouds](https://opencompanion.org/?locus=totality) · [Original](https://web.enterlocus.com/?scene=totality) | “Show me the cloud blanket” · “What’s in the tea club sketch?” | A full sun hangs over the Moonlit Tea Deck. The preset starts at the beginning of the eclipse and uses its midpoint for the cover. | Add a “Jump to totality” marker on the eclipse timeline so visitors can reach the advertised moment or watch it unfold. |
| [Rainy Crescent Bay](https://opencompanion.org/?locus=rainy-crescent) · [Original](https://web.enterlocus.com/?scene=rainy-crescent) | “Show me the rainy bay” · “How did the painter hide it?” | Courtyard Gallery’s wet glass frames the same offshore rocks as Crescent Shore. A reflecting pool and dark paving meet the surf in the foreground. | Use the rocks to line up a dry and a rainy viewpoint. Offer a weather toggle that preserves the camera so visitors can compare the reflections. |
| [Beneath the Reef](https://opencompanion.org/?locus=reef) · [Original](https://web.enterlocus.com/?scene=reef) | “Show me the reef” · “Why count the turtles here?” | A turtle crosses between kelp and coral just beyond Horizon Atelier’s timber deck. The deck appears open to the water. | Add a slim glass edge with a faint deck reflection. Keep the turtle’s route clear so the room reads as an underwater observatory. |
| [Fireside Snow](https://opencompanion.org/?locus=winter) · [Original](https://web.enterlocus.com/?scene=winter) | “Show me the snowy ridge” · “What’s in the mugs?” | A decorated tree and a snowy ridge dominate the cabin window. The left edge crops the stone fireplace. | Turn the armchair slightly toward the fire. Keep the tree and one mountain peak in view when the viewport narrows. |
| [Northern Lights](https://opencompanion.org/?locus=aurora) · [Original](https://web.enterlocus.com/?scene=aurora) | “Show me the northern lights” · “Why sketch from opposite shores?” | Green curtains of light span the sky above dark ice. A single lantern illuminates the right side of the Moonlit Tea Deck. | Carry a faint, broken green reflection across the ice to the railing. Keep the snowy shoreline visible during the brightest sweep. |
| [Cloud Garden](https://opencompanion.org/?locus=cloud-garden) · [Original](https://web.enterlocus.com/?scene=cloud-garden) | “Show me the floating islands” · “What are the seedlings for?” | A porch rail cuts across the path to a bridge and pavilion. A waterfall drops from a floating island beyond them. | Align the porch opening with the bridge. Use a pair of matching lanterns to lead the eye from the cabin to the pavilion. |
| [Villa in the Clouds](https://opencompanion.org/?locus=cloud-villa) · [Original](https://web.enterlocus.com/?scene=cloud-villa) | “Show me the cloud sea” · “Who’s coming for dinner?” | The fire table at Hilltop Villa sits directly below the setting sun. The pool edge blends into the warm cloud layer. | Give the pool a cooler reflection and a narrow highlight along the coping so visitors can see where the terrace ends. |
| [Breaking Waves](https://opencompanion.org/?locus=tidal-veranda) · [Original](https://web.enterlocus.com/?scene=tidal-veranda) | “Show me the surf” · “Who won the last contest?” | A dark plant frames the bright beach at Tidal Veranda. A straight diagonal seam separates the shaded foreground from the sand. | Break up the seam with a shallow sand lip and soft contact shadows. Check the transition at low and high swell. |
| [Shallow Bay Lighthouse](https://opencompanion.org/?locus=shallow-bay-lighthouse) · [Original](https://web.enterlocus.com/?scene=shallow-bay-lighthouse) | “Show me the lens” · “What do the rings do?” | The lantern room opens beside a brass beacon at sunset. The preset specifies a different, distant camera at dawn for the cover. | Offer a second viewpoint matching the cover and a return to the window bench. A visitor could trace the beam from both ends. |
| [Endless Colonnade](https://opencompanion.org/?locus=cloud-promenade) · [Original](https://web.enterlocus.com/?scene=cloud-promenade) | “Show me the columns” · “Why meet at this bench?” | Repeated lamps and columns curve into the sunset beyond a raked garden on Cloud Promenade Terrace. | Give successive garden bays distinct stone arrangements and bench details so a walker can recognize the route back. |
| [Under the Milky Way](https://opencompanion.org/?locus=starry-night) · [Original](https://web.enterlocus.com/?scene=starry-night) | “Show me the Milky Way” · “Why wait in the dark?” | A bright lamp between two terrace chairs sits directly under the Milky Way over the dark bay. | Add a stargazing setting that dims the table lamp but keeps the deck edge visible. Restore the previous light level on exit. |
| [Low Earth Orbit](https://opencompanion.org/?locus=orbit) · [Original](https://web.enterlocus.com/?scene=orbit) | “Show me the coastline” · “What did the last crew choose?” | The curved horizon and a coastline fill the three faceted windows of the Free Capsule. | Offer a small ground track on the cabin desk. Let visitors match a coastline to their position without covering the windows. |
| [Event Horizon: Ring](https://opencompanion.org/?locus=event-horizon) · [Original](https://web.enterlocus.com/?scene=event-horizon) | “Show me the bright ring” · “Why does the light bend?” | The black hole’s bright ring hangs above the same chairs and central lamp used for the Milky Way. | Shift to an off-center seat and turn the table into an observing station. Let visitors adjust the disc’s flow and restore the opening view. |

### Maintaining the collection

[The preset list](../packages/core/src/components/gallery/locusScenes.ts) follows the featured order in the pinned upstream file above. Compare IDs and titles when updating it. Use the preset ID even when it differs from the room or view name. For example, the same terrace looks out over the reef and the black hole.

Keep each room and view pair in [stories.ts](../packages/core/src/components/scene/environment/locus/stories.ts) aligned with the upstream preset. Check the path between the avatar’s starting point, the view and the lamp with the [layout tests](../packages/core/src/components/scene/environment/locus/layouts.node.test.ts). The [catalog tests](../packages/core/src/components/gallery/galleryContent.node.test.ts) compare the prompts and both links on each row.

The [phone story](../packages/core/src/components/gallery/Gallery.stories.tsx) and [gallery tests](../packages/core/src/components/gallery/Gallery.dom.test.tsx) cover the in-app links. Cards use [local illustrations](../assets/environments/locus/). Opening a visit loads scenery from Locus through the [renderer](../packages/core/src/components/scene/environment/locus/render.ts). See the [renderer credits](../apps/web/public/credits/locus.txt) and [content notices](https://github.com/EnterLocus/locus-web/blob/c0ca79f48b2f8fe45d2f802dbf197a0d2741ae36/CONTENT_LICENSES.md) for the terms of use.
