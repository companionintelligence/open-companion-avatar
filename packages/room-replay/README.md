# Room replay

Open **Room replay** in the scene console or use `?roomReplay=1`. Run the standalone version with `node packages/room-replay/offline.cjs ./Room-Replay.html` after pnpm install. Open the HTML locally. The comparison test is `pnpm exec vitest run apps/web/src/room-replay`. The executable examples are in [replay.node.test.ts](../../apps/web/src/room-replay/replay.node.test.ts).

## Exchange

Use Scan’s Compare visits screen to inspect and approve the two walks. Memory’s Things → Room visits is the review and download screen. The receiver uses the pair format in [shared.ts](src/shared.ts). Never put room JSON, object identifiers, account keys, signed URLs or coordinates in a link.

For an appliance deployment, set the exact origin of the trusted Memory installation as `VITE_ROOM_MEMORY_ORIGIN` at build time in Avatar, Compass and Atlas. In Memory’s web build set `VITE_ROOM_AVATAR_ORIGIN`, `VITE_ROOM_COMPASS_ORIGIN` and `VITE_ROOM_ATLAS_ORIGIN`. Use HTTPS origins without a path or trailing slash. Loopback HTTP is for development. Reserve these origins for trusted apps. The direct path requires popup support and an opener during the initial exchange. When a webview or opener policy prevents the exchange, use a file export.

The sender lifecycle test is in Companion-Memory’s `frontend/apps/web/src/pages/ThingsPage/RoomVisits.test.tsx`. Treat a downloaded file as an independent private copy, including the room location when present. Revocation of a live connection cannot recall a copy. Use the registered origin only for global coordinates. Review local-only sightings on the room plan. Never use the plan to infer navigable space or object clearance.

## Fixtures and attribution

The synthetic Kitchen pair in this folder comes from two test Scan captures projected by Memory’s owner controller. The Studio example exercises similar labels. Only those fixed examples have pre-rendered narration. Both MP3 recordings use the stock Kokoro bf_emma synthetic voice. They contain no personal data or music. Body and animation credits and terms are in [harbour assets](../harbour/assets/CREDITS.txt). The local answers and comparison rules have executable cases in [replay.node.test.ts](../../apps/web/src/room-replay/replay.node.test.ts).

The viewer shares `shared.ts` and `receive.ts` with Compass and Atlas. Keep these two files byte-identical between repositories until an independently versioned distribution is available. Update the parity check and all three test suites together when revising the contract.
