# Scenes, and what you can ask in them

Choose a collection in **Gallery → Scenes**. The [scene review](SCENE-AUDIT.md) links to every visit and suggests an improvement for each one.

## Locus visits

Open [Gallery → Scenes → Locus](https://opencompanion.org/?gallery=locus) and choose one of the 17 cards. Each [card](../packages/core/src/components/gallery/Gallery.dom.test.tsx) opens a fresh conversation in the same tab. Browsing the cards uses local illustrations. Visiting a scene needs an internet connection to [load the scenery from Locus](../packages/core/src/components/scene/environment/locus/render.ts).

Open [Ocean Line](https://opencompanion.org/?locus=ocean-line). Choose **Show me**, **Our story** or **Signal** in the [tour controls](../apps/web/src/SceneConsole.tsx), or type these phrases in the message box.

1. “Show me the rails” sends your companion to the view. Listen for a clue about the ferry.
2. “Why does your sister take the ferry?” reveals what she does on deck.
3. “Turn on the signal” sends your companion to the lamp to signal the ferry. “Turn off the signal” switches it off.

The [visit tests](../packages/core/src/components/scene/environment/locus/visit.node.test.ts) cover the scripted answers and actions without a language model. See the [Locus table](SCENE-AUDIT.md#locus) for each scene’s own prompts. Bookmark a visit with `?locus=<preset>`. An explicit `env` or `studio` parameter takes precedence.

## Open Companion scenes

The 21 scenes below also open in **Settings → Scene** or by their address, `?env=<id>`. The
[phone and desktop apps](../packages/core/src/components/scene/environment/scenes/openScene.dom.test.ts) open in the scene they were left in, unless you have chosen another character since.

<!-- scenes: checked by packages/core/src/services/stage/scenesDoc.node.test.ts -->

| Scene | Id | Host | To see | To start and stop | To sit on |
| --- | --- | --- | --- | --- | --- |
| Bay 07 · Night shift | `retrofutura` | June | Tape drives, Green screen, Status panel, Second tape bank, Spare reel | | |
| Maya’s kitchen | `kitchen` | Maya | Stove, Herbs, Jars, Radio, Lamp | Light the stove, Play the radio, Light the lamp | Chair, Bench |
| Theo’s workshop | `workshop` | Theo | Bicycle, Wheel, Work lamp, Tool wall, Window | Turn the pedals, Spin the wheel, Light the lamp | Stool, Bench |
| Iris’s observatory | `observatory` | Iris | Telescope, Orrery, Moon globe, Night sky, Star lantern | Start the drive, Start the planets, Light the lantern | Desk chair, Bench |
| Felix’s record shop | `record-shop` | Felix | Bins, Turntable, Neon sign, Sleeves, Loudspeakers | Play a record, Light the sign | Armchair |
| Arthur’s old gate | `old-gate` | Arthur | Gate, Fire bowls, Maps, Broken column | Open the gate, Light the fires | Fallen stone |
| Ruby’s frozen lake | `northern-lights` | Ruby | Northern lights, Ice crystals, Camera, Ice lanterns | Wake the lights, Grow the crystals | Sled |
| Oscar’s star deck | `star-deck` | Oscar | Window, Helm, Ship model, Tree | Start the jump, Raise the shield | Sofa |
| Simon’s stage | `concert-stage` | Simon | Spark fountains, Smoke machines, Light board, Drum kit | Set off sparks, Start the smoke, Start the lights | Flight case |
| Machine room | `datacenter-1970s` | | RAMAC 305, Disk storage, Tape unit, Xerox Alto, CP-500, Plugboard, IBM 1401, Spare reel, Punch cards | Wind the tape | |
| 1960s · The payroll room | `museum-1960s` | June | Processor, Tape drive, Card reader, Printer | Wind the reels | |
| 1970s · Who gets a computer? | `museum-1970s` | June | Cray, Altair, Apple Two, Vax | Run the program | |
| 1980s · Pixels and sound | `museum-1980s` | June | Commodore, Amiga, Micro Vax, Macintosh | Start the demo | |
| 1990s · Going online | `museum-1990s` | June | NeXT workstation, Pentium PC, iMac, ThinkPad | Go online | |
| Cinder Gate | `cinder-gate` | | Sealed letter, Plinth, Dial, Aqueduct, Arch, Lantern, Searchlight | Open the gate, Start the searchlight | Bench |
| Tidewatch | `tidewatch` | | Lamp, Bollard, Signal post, Boathouse, Windsock, Life ring, Searchlight | Call the tide, Start the searchlight | Bench |
| Aurora Post | `aurora-post` | | Prism, Sample stand, Tripod, Lodge, Ice basin, Field case, Searchlight | Grow the ice, Start the searchlight | Bench |
| Storm Orchard | `storm-orchard` | | Spindle, Workbench, Generator, Windmill, Coil, Pear tree, Searchlight | Light the mill, Start the searchlight | Bench |
| Star Ferry | `star-ferry` | | Beacon, Charger, Console, Airlock, Dish, Landing pad, Searchlight | Call the ferry, Start the searchlight | Bench |
| Gaussian workshop | `gaussian-workshop` | | Drill, Tape measure, Armchair, Plant | | |
| Studio | `none` | | | | |

<!-- /scenes -->

For a guided history of computing, [visit the museum](MUSEUM.md). Try “Give me a tour”, “Tell me a story” or
“Quiz me” in any decade. Ask “What’s the answer?” to hear the explanation.

### Interactive worlds

Open **Gallery → Scenes → Interactive worlds**, then choose a card. **Join story** lets you address
the two residents in the message box. **Explore** gives the selected companion the next action.
Choose a task and press **Go**. **Replay story** restores the original prop and cast positions.
The [browser scenarios](../tests/scenarios/dioramas.spec.ts) cover these paths and the phone controls.

Try asking “Take the prism to the tripod” at Aurora Post, then “Grow the ice” and “Show me the lodge”.
The [world tests](../packages/core/src/components/scene/environment/scenes/worlds.node.test.ts)
exercise the names in the table, including portable objects, both switches and the bench.
[Stage tests](../packages/core/src/components/scene/environment/dioramas/stage.node.test.ts)
check the rendered prop, the effect clock and the searchlight on replay.

### Returning to a story

| Collection | How to resume on this browser | What carries over | How to clear it |
| --- | --- | --- | --- |
| [17 Locus visits](../packages/core/src/services/llm/locusChat.dom.test.ts) | Select **Live AI → Remember our conversation** each time with the same guide | Six recent exchanges, up to 24 short notes from your own words and milestones for reaching the view and lighting the signal | **Live AI** or **AI on → Forget conversation** |
| [21 original scenes](../apps/web/src/ensemble/ensemble.node.test.ts) | Select **Live cast → Remember this scene** when joining | Chapter, route and the latest note per speaker for 30 days from the last change. Transcripts stay in the tab. | **Review saved story → Forget saved story** before joining, or **Forget this scene** during a visit |

In Ocean Line try “Next time let’s light the signal.” Come back, opt in and ask “Where did we leave off?” Answer “Yes please” to accept the fresh offer, or “Not now” to stay put. [Action tests](../packages/core/src/services/useAgent.stage.dom.test.tsx) cover accepting, declining and talking about a plan. [Hosted dialogue tests](../apps/web/src/ensemble/locus.node.test.ts) cover the current lamp state, scene facts and the limit of four notes per request. Shared browser users can read local data. No cross-device sync is involved.

### Live cast

Open a scene and choose **Live cast**. **Watch them improvise** lets the companions talk first.
Use **Join conversation** to interrupt or choose **Join live scene** for a greeting. Try “Nell, remember
that I collect postcards” in Maya’s kitchen, then ask “Nell, what do I collect?” Open **Memory**
to check the note, switch automatic exchanges on or off, or **Forget this scene**.
The [phone scenario](../tests/scenarios/live-cast.spec.ts) covers joining, clearing and leaving.

The [cast tests](../packages/core/src/components/scene/environment/live/sceneCast.node.test.ts)
check the two roles in each scene, their voices, accessible floor and available actions. All 21 scenes have a pair and an outing.
The director handles movement and props. At a fork, you can say “Choose the second option” to follow that branch. Ask “Let’s pick up where we left off” to continue an available task.
Each scene keeps up to six completed exchanges and one note per speaker in this tab.
[Session tests](../apps/web/src/ensemble/ensemble.node.test.ts) cover interruption, incomplete turns,
separate notes, stale actions and local inference. Microphone input still uses the speech recognition
provider configured in the app.

The [journey tests](../packages/core/src/components/scene/environment/live/episodes.node.test.ts) run
both routes through each location. Finish the first action, decide which clue to follow, then use the
travel button to take the cast to the second location. **Try the other path** reopens the story.

On [Open Companion](https://opencompanion.org/?gallery=scenes), **Online cast** sends scene dialogue,
actions and scene notes to Cloudflare Workers AI after you opt in. [The Pages tests](../apps/web/src/ensemble/hosted.node.test.ts)
cover the allowed actions and visitor context. The [voice loader](../apps/web/src/ensemble/voices.ts)
downloads about 70 MB to synthesize speech in the browser. The download can recur if the cache is cleared.

For the optional local voice studio, start Ollama with the default model in
[the studio script](../scripts/island_studio.py) available. Use a terminal at the repository root.
The first run may download the model and voice presets.

```sh
pnpm --filter @ci-avatar/web build
uv run --with ptts==0.10.2 scripts/island_studio.py --port 4628
```

Open the [local gallery](http://127.0.0.1:4628/?gallery=scenes). On a static build, live dialogue needs
an available browser model or a loaded WebLLM engine. Voices depend on the device. The
[caption-only scenario](../tests/scenarios/live-cast.spec.ts) exercises the controls without a local voice.
The [recorded exchanges](../packages/core/src/components/scene/environment/dioramas/director.node.test.ts)
remain available without a model.

After editing the [dialogue](../packages/core/src/components/scene/environment/dioramas/dialogue.json),
run `uv run --with ptts==0.10.2 scripts/island_voices.py` with FFmpeg available. Review the generated
banks with `uv run --python 3.12 --with faster-whisper scripts/check_island_voices.py` before rebuilding.

### Gaussian workshop and local scenes

Try `?env=gaussian-workshop` and say “Show me the drill” or “Show me the plant”.
The workbench, walls and floor are authored splats. The drill, tape measure, armchair and potted plant
are trained Gaussian models from [DX.GL’s CC0 multiview dataset](https://huggingface.co/datasets/dxgl/multiview-datasets).
The visual model and the walking boundaries are separate. The visitor can point and walk to these four objects.

For a personal backdrop, open **Studio → Settings → Scene → Gaussian scene**. Select a local 32-byte
`.splat` file or a binary little-endian 3DGS `.ply` with float properties. A regular point cloud has
neither the Gaussian shape nor the opacity data. The loader accepts up to 500,000 Gaussians and 128 MiB,
takes colour from the constant spherical harmonic term and ignores higher bands. Choose the up axis,
then adjust the scale, turning angle and position. **Save** keeps the preview for this visit and
**Cancel** restores the previous one. The capture stays in memory and clears on reload. The Studio
floor stays clear for walking, with no inferred collisions or object labels from the capture.
In immersive AR, the visitor sees the surrounding room instead.

The decoder, load limits and depth ordering are covered by `gaussian.node.test.ts`. Scene boundaries
and object commands are checked in `scenes.node.test.ts`.

With no model connected, a host answers from the script of the scene, and says so when asked something it does not
cover. In a scene without a host the avatar knows what each thing is, and answers the rest from
[one shared script](../apps/web/public/assets/directed-responses.json). In your own room a host keeps to what holds
anywhere in their own script, in their own voice, and anybody else has the shared script alone. What every visitor may
need to know is answered from the shared script everywhere: ask “Is this private?”, “Can you see me?”, “How do I talk to
you?” or “How do I get out of here?”. A connected model is told who it plays, what is in the room, and that the app moves
its body.

## What to say

Type it, say it, or use the buttons under **Move**, which show the words for each. This works in every scene, for the
things that scene has. The examples are from Maya's kitchen.

<!-- orders: checked by packages/core/src/services/stage/scenesDoc.node.test.ts -->

| To | For example |
| --- | --- |
| Walk together, or wait | “Follow me” · “Walk with me” · “Wait here” · “Stop” |
| Come near, or give you room | “Come here” · “Come closer” · “Come here in a minute” · “Take two steps back” · “Get out of the way” |
| Stand somewhere | “Stand in front of me” · “Go to my left” · “Go over there” · “Take three steps toward the radio” · “Go behind the chair” · “Stand between the stove and the radio” · “Go to the window and back” · “Go back to your place” |
| Walk round something | “Walk around the table” · “Walk around me” · “Walk in a circle” · “Walk up and down” |
| See what is here | “Give me a tour” · “Next” · “What should I look at first?” · “What else is there?” · “Show me the herbs” · “Point at the radio” · “Bring me the jars” |
| Start and stop things | “Light the stove” · “Play the radio” · “Turn it off” |
| Look, point and touch | “Look at the jars” · “Look up” · “Look to your left” · “Point at me” · “Touch the stove” |
| Sit and stand | “Have a seat” · “Sit on the bench” · “Sit by the window” · “Sit across from me” · “Stand up” |
| Turn, and set the pace | “Turn around” · “Turn left” · “Turn 90 degrees to the right” · “Face me” · “Walk faster” · “Run to the stove” · “Tiptoe to the window” |
| Gestures and faces | “Wave” · “Dance” · “Take a bow” · “Do a squat” · “Spin three times” · “Raise your hand” · “Tell me a secret” · “Surprise me” · “Do that again” · “Smile” · “Look surprised” |
| Meet its hand | “High five” · “Shake my hand” |
| Have it in your own room | “Follow me to the kitchen” · “Come over to the window” · “Sit next to me on the couch” · “Get off the table” · “Wave to grandma” · “Let’s take a selfie” · “Get smaller” · “Life size” |
| Take up a walk again | “Keep going” · “Go on with the tour” |
| Get help | “What can I say?” |

<!-- /orders -->

- For “go over there”, tap or click the floor first. In a [headset](HEADSET.md), point at it. “That” is the thing you
  point at: “What’s that?”, “Turn that off”.
- Orders can follow one another: “Go to the stove, light it, then sit down.” One may also come after a remark: “I can’t
  hear you, come closer.” The rest of a sentence is answered as usual: “Follow me and tell me what’s for supper.”
- “It” is the last thing you or the avatar spoke of, and for “turn it off” the last one that can be switched. “No, the
  window” and “No, the other way” put the last order right. So does “No, the other one” where there are two of a kind,
  such as two seats or two hands. “And the lamp?” asks the same of another thing.
- “Don’t” refuses an order: the avatar stays where it is, or does what you want instead. “Don’t sit on the bench, sit on
  the chair.” “Go to the window, not the stove.” “No sparks, please” is a refusal too, and “No sparks tonight?” only a
  question.
- What starts by its name alone also starts when you wish for it: “Can we have some sparks?”, “I want a light show.”
- “Walk with me”, said in a headset or behind a phone, has it come along a little ahead of you and to a side, where you
  see it, at your pace. In a passage it goes on ahead or comes after you, and when you stop it turns to you. On a screen
  it comes after the camera and stands in front of it.
- “Walk around” goes on until you say stop, or for three places when another order follows it.
- “Walk around the table” goes all the way round where there is floor. Otherwise it goes as far as it can to either side
  and comes back. Where there is too little for that, and for a walk around you, it says so.
- What you ask for while the avatar is still loading, it does as soon as it is there.
- A host may offer to start something in their greeting: “Shall we try it?” A “Yes” or a “Yes, open it” right after that
  starts it. “No, I’m good” does not.
- At the old gate, on the frozen lake, on the star deck and on the stage, what it starts fills the whole scene. So it
  walks back to where it began. On a screen the view goes there first, so that you see how it begins, unless you have
  taken hold of the view meanwhile. On one that is higher than wide the host would be left outside it, so there it waits
  until they are halfway back. Two who walk together stay together.
- In Bay 07 and the machine room, the avatar can carry a spare reel. In the machine room it can also carry punch cards.
  Ask for fixed equipment and it points it out.
- For a high five or a handshake it steps up and holds a hand out. In a headset it waits for yours. On a screen it goes
  through with it alone.
- “Stop” ends a walk, a gesture and a reply. “Keep going” takes the walk up again for the next five minutes. “Be quiet”
  ends the reply alone, and on a tour the tour with it. “Stop everything” also turns off all that is on, unless you
  name something that is to stay on.
- In your own room it knows no furniture by name, unless a headset has named a seat. “Come over to the window” brings it
  to you there. To send it somewhere you are not, tap or point at the floor.
- Words that only sound like an order stay conversation: “Follow me on social media”, “Walk me through it”.

You can also tap the floor to send the avatar there, tap a seat to have it sit down, tap a thing to be shown it and
once more to start or stop it, or steer with the arrow keys. What works a thing from afar counts as that thing, such as
the bell that wakes the northern lights. A tap on the avatar gets a wave, and the next ones a nod, a cheer and a shrug.
On a touchscreen it opens what the avatar can do instead, and a stick in the corner steers it. Drag to look around the
room, and scroll or pinch to go nearer or back, as far as its walls. The gallery's **Things to say** page has buttons
to try: orders for the scene you are in, questions for its host, and some small talk.

An orb has no arms and no face. It walks with you, shows you round and talks like the others, and asked for a gesture it
glows.

## How it works

`hear` in [`commands.ts`](../packages/engine/src/walk/commands.ts) splits what the visitor said into orders and a
question. The [`Director`](../packages/engine/src/walk/director.ts) carries the orders out one after another. The
[`Walker`](../packages/engine/src/walk/navigation.ts) finds the way and keeps off furniture and people. None of the
three needs a renderer: they work from words, times and places alone.
[`Stage.tsx`](../packages/core/src/components/scene/stage/Stage.tsx) moves the avatar to where they say.

| What holds | Test |
| --- | --- |
| Only the visitor's words and buttons move the avatar. A reply never does | [`useAgent.stage.dom.test.tsx`](../packages/core/src/services/useAgent.stage.dom.test.tsx) |
| An order is carried out at once, with no model | the same |
| One given while the avatar is still loading is carried out once it is there | [`stageService.node.test.ts`](../packages/core/src/services/stage/stageService.node.test.ts) |
| Each button does what its words do | [`stageCommands.node.test.ts`](../packages/core/src/services/stage/stageCommands.node.test.ts) |
| A stop takes effect in the same moment, wherever the walk had got to | [`director.node.test.ts`](../packages/engine/src/walk/director.node.test.ts) |
| “Stop everything” also turns off all that is on, whatever is said before or after it, and nothing where something is to stay on. Praise, a question and “end it all” switch nothing | [`commands.node.test.ts`](../packages/engine/src/walk/commands.node.test.ts) |
| From somebody who may be in danger it is a stop alone, and the avatar stays with them | [`stageService.node.test.ts`](../packages/core/src/services/stage/stageService.node.test.ts) |
| On a screen the camera keeps the avatar and what it shows in one picture | [`onlooker.node.test.ts`](../packages/core/src/components/scene/stage/onlooker.node.test.ts) |
| It backs away only until there is a wall behind it | [`clearance.node.test.ts`](../packages/core/src/components/scene/stage/clearance.node.test.ts) |
| In the machine room a visitor's own view stays over the floor, however far they turn it | [`tether.node.test.ts`](../packages/core/src/components/scene/stage/tether.node.test.ts), [`view.spec.ts`](../tests/view.spec.ts) |
| An orb says that it has no arms and no face | [`stageReplies.node.test.ts`](../packages/core/src/services/stage/stageReplies.node.test.ts) |
| The avatar never walks through furniture, or up to a person in a headset or behind a phone nearer than 0.84 m (0.55 m while it is steered by hand or sits down) | [`director.fuzz.node.test.ts`](../packages/engine/src/walk/director.fuzz.node.test.ts) |
| June tours each museum room, operates its demonstration and answers the quiz | [`museum.node.test.ts`](../packages/core/src/components/scene/environment/scenes/museum.node.test.ts) |
| The avatar can walk between the starting point, view and signal in each Locus room | [`layouts.node.test.ts`](../packages/core/src/components/scene/environment/locus/layouts.node.test.ts) |
| Every thing and seat in the 21 Open Companion scenes can be reached | [`scenes.node.test.ts`](../packages/core/src/components/scene/environment/scenes/scenes.node.test.ts) |
| Whoever shows a thing stands beside it, not in front of it | the same |
| After starting or stopping something that fills the scene, a host is back where they began, and nothing in a scene is named that is not there | [`effectScenes.node.test.ts`](../packages/core/src/components/scene/environment/scenes/effectScenes.node.test.ts) |
| A tap finds what it is meant for, also where one thing stands before another or is worked from afar | [`StageTouch.dom.test.tsx`](../packages/core/src/components/scene/stage/StageTouch.dom.test.tsx) |
| The view is back before them, or halfway on a screen higher than wide, unless the visitor has taken hold of it, and turns to them if they stop on the way | [`Stage.dom.test.tsx`](../packages/core/src/components/scene/stage/Stage.dom.test.tsx), [`onlooker.node.test.ts`](../packages/core/src/components/scene/stage/onlooker.node.test.ts) |
| On Simon’s stage, a question about flashing lights is answered as one, also where it names the show, and “no flashing lights” or “stop the strobe” ends the show | [`questionBank.node.test.ts`](../packages/core/src/services/llm/config/questionBank.node.test.ts), [`effectScenes.node.test.ts`](../packages/core/src/components/scene/environment/scenes/effectScenes.node.test.ts) |
| A yes to a greeting that offers to start something starts it, and a friendly no or a later “okay” does not | [`guide.node.test.ts`](../packages/core/src/services/llm/config/guide.node.test.ts), [`useAgent.stage.dom.test.tsx`](../packages/core/src/services/useAgent.stage.dom.test.tsx) |
| What a switch sets off once, such as a bell that rings and swings or the first smoke, begins with that switch, and not for a visitor who comes later | [`Effects.dom.test.tsx`](../packages/core/src/components/scene/environment/Effects.dom.test.tsx), [`BakedRoom.dom.test.tsx`](../packages/core/src/components/scene/environment/BakedRoom.dom.test.tsx), [`ConcertStage.dom.test.tsx`](../packages/core/src/components/scene/environment/shows/ConcertStage.dom.test.tsx) |
| The lights of an effect throw the shadow of the host, and never take more light from the floor than there is | [`Shade.dom.test.tsx`](../packages/core/src/components/scene/environment/Shade.dom.test.tsx) |
| The light of an effect never flickers so much that it would flash, and stands still for a visitor who asked for less motion | [`levels.node.test.ts`](../packages/core/src/components/scene/environment/levels.node.test.ts) |
| The light show keeps time with its music and answers its drums, with no more than three flashes in any second | [`clock.node.test.ts`](../packages/core/src/components/scene/environment/shows/concertStage/clock.node.test.ts), [`rig.node.test.ts`](../packages/core/src/components/scene/environment/shows/concertStage/rig.node.test.ts) |
| A room and what is drawn besides it are seen together, and its plants not before it. When a file does not come it is asked for once more, and the room stands without it | [`rooms.dom.test.tsx`](../packages/core/src/components/scene/environment/scenes/rooms.dom.test.tsx), [`twice.node.test.ts`](../packages/core/src/components/scene/environment/twice.node.test.ts), [`pictures.dom.test.tsx`](../packages/core/src/components/scene/environment/pictures.dom.test.tsx), [`HouseLight.dom.test.tsx`](../packages/core/src/components/scene/environment/live/HouseLight.dom.test.tsx) |
| A second location that does not come takes nobody along, and the room is there again on the way back | [`SecondLocation.dom.test.tsx`](../packages/core/src/components/scene/SecondLocation.dom.test.tsx) |
| In the rooms made by `scripts/rooms` nothing stands where the avatar can walk, and no arm, head or back goes through the furniture | [`rooms.test.mjs`](../scripts/rooms/rooms.test.mjs) |

Orders are understood in English only. The avatar can operate fixed equipment and carry loose objects.
See [the prop tests](../packages/core/src/components/scene/environment/scenes/props.node.test.ts).
Floors are flat, on one level, except outdoors in Cinder Gate, Aurora Post and Storm Orchard and in the second
locations of the live cast, where the ground rises.

## Moving things in Bay 07 and the machine room

In Bay 07, ask June to “Grab the spare reel”, then “Put the spare reel on the tape shelf”.
To return it, say “Put the spare reel on the reel stack”.

Open the machine room and choose **Move → Show me**. Try **Grab spare reel**, then **On tape shelf**.
You can also type or say “Put the spare reel on the tape shelf”, “Grab the punch cards”, “Put them on the desk”
and “Wind the tape”. “Stop winding” restores the normal intermittent motion. Tap the loose object to collect it,
then tap a fixture to put it down. The CP-500 has the desk, the tape unit has the shelf and the RAMAC has the card tray.

Each **slot** stores a resting point in metres, a clear place to stand and the names a visitor can use. A **portable**
item starts at its home fixture. Only one item fits on a surface or in the hand. An interrupted walk keeps a held
item with the avatar. Changing rooms or avatars starts a fresh visit.
