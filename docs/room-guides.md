# Talk through two reviewed Scan visits

## Continue on another device

From Places in Memory, compare two reviewed records from the same room. Open the workspace, choose to save a conversation, select Oscar, June or Iris and allow that guide. Check the Memory site displayed in Avatar before continuing. Keep Memory open. End the review to close access.

On the second device, sign in to the same Memory account, open the same pair and permit a saved conversation again. Select any of the three guides. Try these questions in order.

1. Ask Oscar “What moved?” Select a point and ask “How sure are you?”
2. Tell June “Remember that I want to check the shelf next time.”
3. On another device, ask Iris “What did I tell June?”

The conversation holds up to 24 exchanges for that exact pair of revisions. A note is something you said. It does not establish what the scans show. Refresh before resending an unconfirmed save. **Clear conversation** affects all devices and leaves separately attached plans in place.

## Use a file privately

Open the app at `/?visits` while signed out. Choose **Review a private file on this device**, select a reviewed visits file and choose **Talk with the guides in this tab**. This mode keeps the conversation in the tab. Avoid sharing the files.

Under **Conversation and scan privacy**, you can attach an optional JSON plan pair. It needs the schema `companion.floor-plans.v1`, a `visits` array with exactly two matching `visitId` and `revision` receipts in A/B order, and a `plans` array in the same order. Each plan contains only `outlines` (polygons of metre coordinate pairs), `walls` and `openings` (segments of four coordinates). Use a verified source mapping. Never match by a room name alone.

Choose **Step inside** to look around the outline sketch. The wall heights and camera positions are illustrative. Each walk has its own frame. Use **View plan** then **View points** to inspect the separate reviewed landmarks. Neither the sketch nor a point-to-point distance establishes usable clearance. Upload times cannot establish capture order.

## Voices and model

Select **Speak replies on this device** for local English speech. A microphone control appears when the browser offers on-device recognition. Review the transcript before sending. Device voice availability and pronunciation vary. For unfamiliar phrasing, you can opt into a local WebGPU model. It interprets questions against reviewed labels. The application computes measurements from the records. It does not send prompts to an external language service.

## Checks

Run `pnpm exec vitest run packages/core/src/services/memory packages/core/src/components/memory`. The tests cover message validation (`guideChannel.node.test.ts`), access expiry and origin confirmation (`SelectedVisits.dom.test.tsx`), dialogue and model interpretation (`guideDialogue.node.test.ts`, `guideLanguage.node.test.ts`), camera clipping (`InsideVisit.node.test.ts`) and avatar rigs (`GuideScene.node.test.ts`). The model tests substitute a worker. Verify the real download, microphone, speakers and GPU separately on the intended device.
