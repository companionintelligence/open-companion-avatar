# Companion Avatar Studio

Open **Gallery → Avatars → Avatar Studio** in the Marketplace web app, or append `?studio=1` to its base address. Finish the first-visit screen if it appears. Author in a browser window before entering XR. The app uses the same stage, animated bodies, speech service, model settings and conversation as the room.

## Make an interview coach

1. Choose **Library → Nora** and review her role, direction, example and voice. For a new character, use **Character → New guide**.
2. Enter a name and a short role. Pick a body or neural portrait. Maya, Harriet, Oscar and Arthur have a second outfit. Switch among the four light presets and use Face, Portrait and Full body to check the fit.
3. Under **Voice**, choose a preset and movement style. Give the guide one short direction such as “Ask about one project, then suggest one way to make the answer more specific.” The example helps someone browsing the library. The model receives the direction and role, without the example.
4. Under **Audition**, watch a wave and a walk. Use Look at me, Smile and Surprise to check facial motion. Turn, point to a machine, pick up a portable prop and return it to a surface. Check for a stable neckline, natural blinking and eye contact as the head turns. Use **Test mouth movement** to check the lips closing on M, B and P and rounding on “bowls”. Stop cancels the trial.
5. Choose **Save** for this browser, **Save a copy** for a variant or **Use guide** to return to the room. Using a guide activates it for the session. The back arrow discards unapplied edits. Choose a different avatar to end the custom role. Saved packs can be opened again from Library.

Connected chat uses the configured model and endpoint. Scripted experiences keep their authored answers. A preset selects the closest voice supported by the configured engine. Device voices, locales and availability vary. A speech sample can send its fixed line to the configured speech service. Studio never needs the microphone to edit a guide.

## Make an animal guide

Choose **Animals** in the appearance filter. Pick **Maine Coon**, **Labrador Retriever** or **Alpaca**, then set a name, role and voice. Use **Full body** in **Audition** to check foot contact during a walk. Tap **Wag tail** or **Eat** for the dog, **Perk up** or **Chew** for the alpaca, and **Act cute**, **Sleep** or **Wake up** for the cat.

Choose **Use guide** to bring the animal into the room. In a solo virtual room with space for the cat tree, tapping its toy invites the Maine Coon to play. The Labrador and alpaca use subtle head movements during speech. Only the cat has a jaw joint. See the [animal rig notes](../assets/README.md#animal-guides) and [rig tests](../packages/core/src/components/scene/avatar/animalRig.node.test.ts).

## What the checks mean

| Check | What it measures | Follow-up |
| --- | --- | --- |
| Animal rig | Mapped paws or feet and presence of a jaw joint | Verify the gait and ground contact in Full body view. |
| Human rig | The loaded body’s resolved upper-body joints and expression mappings | Missing head, neck or arm slots need a humanoid map or renamed bones. Inspect actual motion separately. |
| Local GLB or VRM | Header, joint bindings and named expressions read from the embedded glTF JSON | This is a preflight check. It does not install or execute the model, fetch external resources or guarantee a good pose. The file limit is 128 MiB and the JSON limit is 4 MiB. |
| Bundled Gaussian portrait | Actual point count and motion fields containing nonzero displacement | Check speech, blink and gaze in motion. A nonzero channel can still have poor alignment. |
| Voice | Playback and timing from the active speech adapter | A device may supply word boundaries only. See [voice timing](VOICE-PIPELINE.md) for stream formats and limitations. |

## Create a private Gaussian portrait

Open **Capture**, select Photo, Scan or LAM and confirm that you have permission. **Choose source & save job ZIP** writes an uncompressed archive locally using a browser worker. The archive contains the original file, including any metadata, and the job settings. Keep the ZIP private. Unpack into a new, private input folder. On a memory-constrained device, choose **Download worker settings** and put the source beside `job.json` manually.

Follow the [offline worker guide](STUDIO-WORKER.md) for source alignment, dependency setup and CPU or CUDA processing. Check `report.json`, then use **Preview a finished pair** to select the matching `.splat` and `.face` files together. A custom portrait is a session-only head. Using it does not create a portable full-body character. The four bundled heads have separate fitted bodies.

The photo path estimates a front surface. The scan path preserves supplied geometry within a point budget. Both estimate motion. LAM uses supplied motion. Lighting balance and neckline color are optional appearance corrections. None of these paths trains a new identity model.

## Share a guide

Export a version 1 pack from **Library**. The JSON includes the text you entered, preset IDs, asset references, SHA-256 fingerprints and use notes. It does not include chat, account state, inference settings, voice recordings or source media. Avoid private information in user-authored text. Import the file, inspect the settings and confirm them before activating or saving. A format check cannot tell whether a direction is appropriate.

The Marketplace collection is per installation. An operator can [review, approve or remove a pack](STUDIO-PUBLISHING.md). Publishing is an explicit offline action. There is no public write API. A mounted catalog is served at `/studio/catalog.json`. Changes appear when Studio reopens. Local saves are stored as `ci.studio.guides.v1`, up to 48 entries per browser origin. Export before clearing site storage.

## Development checks

From the checkout, use the repository's Node and pnpm versions. Verify the bundled models before building. Regenerate the reference index with `node scripts/studio/index-assets.mjs` only after reviewing intentional asset changes.

```sh
node scripts/studio/index-assets.mjs --check
pnpm exec vitest run apps/web/src/studio scripts/studio/publish.test.mjs
pnpm run check:stories Gallery
pnpm exec tsc -b apps/web
```

For a local production server set `PORT` to the loopback port and run `node apps/web/qa/studio.mjs`. Use `STATIC=1` only for a static preview lacking runtime config. Set `ARTIFACTS` to a private output directory to save screenshots. Optional fixtures are `RIG` for June's approved GLB, `PHOTO` for an authorized synthetic portrait and `PAIR` for a worker output basename without its extension. The test blocks nonlocal traffic and writes to the server, uses a fresh browser context and does not request microphone access.

## Design sources

[Soulgem](https://github.com/1337hero/soulgem/tree/f288cd98b284e24f1c197ee4b6541d539e18da47) informed the character and voice workflow and the decision to begin playback before complete timing analysis. [Splat Foundry](https://github.com/1337hero/splat-foundry/tree/c947334c317abca9369bd06c5dd375f3a3d25151) informed the separation of appearance correction, motion, fitting and offline compute. The implementation uses Companion's own runtime. No source, portraits or training weights from those projects are bundled.
