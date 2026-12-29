# Talk through two reviewed Scan visits

## Continue on another device

From Places in Memory, compare two reviewed records from the same room. Open the workspace, choose to save a conversation, select Oscar, June or Iris and allow that guide. Check the site displayed in Avatar, then select **Continue with this Memory**. Keep Memory open and Avatar in front. A brief connection failure can recover inside the current permission window. Hiding an active review, losing access or missing the full renewal window ends it. Reopen from Memory and check the last saved message before retrying. See `SelectedVisits.dom.test.tsx` and `GuideRoom.dom.test.tsx`.

On the second device, sign in to the same Memory account, open the same pair and permit a saved conversation again. Select any of the three guides. Try these questions in order.

1. Ask Oscar “What moved?” Select a point and ask “How sure are you?”
2. Tell June “Remember that I want to check the shelf next time.”
3. On another device, ask Iris “What did I tell June?”

The conversation holds up to 24 exchanges for that exact pair of revisions. A note is something you said. It does not establish what the scans show. Refresh before resending an unconfirmed save. **Clear conversation** affects all devices and leaves separately attached plans in place.

## Use a file privately

Open the app at `/?visits` while signed out. Choose **Review a private file on this device**, select a reviewed visits file and choose **Talk with the guides in this tab**. This mode keeps the conversation in the tab. Avoid sharing the files.

Under **Conversation and scan privacy**, you can attach an optional JSON plan pair. It needs the schema `companion.floor-plans.v1`, a `visits` array with exactly two matching `visitId` and `revision` receipts in A/B order, and a `plans` array in the same order. Each plan contains only `outlines` (polygons of metre coordinate pairs), `walls` and `openings` (segments of four coordinates). Use a verified source mapping. Never match by a room name alone.

Choose **Step inside** to look around the outline sketch. The wall heights and camera positions are illustrative. Each walk has its own frame. Use **View plan** then **View points** to inspect the separate reviewed landmarks. Neither the sketch nor a point-to-point distance establishes usable clearance. Upload times cannot establish capture order.

## Talk and listen

1. Select **Voice chat**. Use installed, local English voices and on-device recognition when available. If the browser lacks a local speech pack, choose **Download speech recognition**. If it lacks a voice, choose **Use downloadable voices**. Use Wi-Fi for the first downloads.
2. Choose **Start voice chat** and allow microphone access. In a shared review, Memory saves each final question and reply automatically. For an editable draft, use the mic beside the message and check the transcript before sending. Short phrases, room noise and unfamiliar names can confuse recognition.
3. Ask “Oscar, what changed between these visits?” After the answer, wait for **Listening**. Try “June, where was the fridge?” and “Iris, how sure are you?” Use **Interrupt and listen** to skip a reply. The mic is off during playback. Use **Stop voice chat** or say “stop listening” during your turn.
4. **Speak replies on this device** also works with typed messages. Select the speaker beside a reply to hear it again. The guide follows speech playback and can use a sheet of rendered poses on devices without a working WebGL renderer.

The optional English recognizer downloads about 65 MB from the app and Hugging Face. It runs in a worker on the device. Optional voices fetch about 30 MB of tools and 63 MB per guide from Hugging Face, cdnjs and jsDelivr. Browsers without usable storage can repeat downloads. These hosts receive ordinary asset requests. The app keeps microphone samples local. Mobile store builds disable these optional downloads. See `offlineSpeech.dom.test.ts`, `GuideRoom.dom.test.tsx`, `guidePlayback.dom.test.ts` and `vits.worker.node.test.ts`.

Answers use the reviewed landmarks and shared turns. For unfamiliar phrasing you can opt into a local WebGPU interpreter. The app computes measurements from the records. A headset can open the review in its browser panel. **Step inside** is a perspective sketch with navigation controls.

## Checks

Run `pnpm exec vitest run packages/core/src/services/memory packages/core/src/components/memory`. The tests cover message validation (`guideChannel.node.test.ts`), access expiry and origin confirmation (`SelectedVisits.dom.test.tsx`), dialogue and model interpretation (`guideDialogue.node.test.ts`, `guideLanguage.node.test.ts`), camera clipping (`InsideVisit.node.test.ts`) and avatar rigs (`GuideScene.node.test.ts`). The model tests substitute a worker. Verify the real download, microphone, speakers and GPU separately on the intended device.
