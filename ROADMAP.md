# Roadmap

## Phase 1: Run Reliably on Quest 3 + iPad

- [XR session UX: enter/exit, recenter, scale](https://github.com/companionintelligence/companion-avatar/issues/47)
- [XR-safe UI layout for headsets](https://github.com/companionintelligence/companion-avatar/issues/48)
- [Onboarding + mic permission flow](https://github.com/companionintelligence/companion-avatar/issues/62)
- [Spatial audio for avatar voice](https://github.com/companionintelligence/companion-avatar/issues/50)
- [Docs: Quickstart for Quest 3 / iPad / XREAL](https://github.com/companionintelligence/companion-avatar/issues/67)

## Phase 2: Stabilize + Instrument + Test

- [WebXR emulator smoke tests](https://github.com/companionintelligence/companion-avatar/issues/64)
- [Device-specific E2E runs](https://github.com/companionintelligence/companion-avatar/issues/65)
- [CI: Preview deployments for PRs](https://github.com/companionintelligence/companion-avatar/issues/71)
- [Connection diagnostics UI](https://github.com/companionintelligence/companion-avatar/issues/57)
- [Provider config UI (model/URL)](https://github.com/companionintelligence/companion-avatar/issues/56)

## Phase 3: Product Depth + Agent Capability

- [In-world XR chat panel](https://github.com/companionintelligence/companion-avatar/issues/49)
- [Agent modes and prompt templates](https://github.com/companionintelligence/companion-avatar/issues/52)
- [Structured memory with privacy controls](https://github.com/companionintelligence/companion-avatar/issues/53)
- [Tool registry and agent actions](https://github.com/companionintelligence/companion-avatar/issues/54)
- [Avatar personalization: models, outfits, voices](https://github.com/companionintelligence/companion-avatar/issues/51)
- [Response pacing controls](https://github.com/companionintelligence/companion-avatar/issues/58)
- [Voice test screen](https://github.com/companionintelligence/companion-avatar/issues/63)
- [Docs: Agent behavior and safety policy](https://github.com/companionintelligence/companion-avatar/issues/69)

### Shared scene interactions

**In the web source.** [Try June and Alma in the payroll room](docs/interaction/README.md#try-the-payroll-room). The [shared API tests](packages/core/src/services/stage/directedInteraction.node.test.ts) drive authored actions through the Director, replay interrupted requests and check which guests can recall each result. [Contact tests](packages/engine/src/walk/directedOrder.node.test.ts) cover revoked permissions, blocked approaches and moved targets. This work addresses #53 and #54.

1. **Verify the web experience on devices.** Repeat the [tape-drive checks](docs/interaction/README.md#try-the-payroll-room) in mobile and desktop shells. Measure the first audible response separately from the time it takes June to reach the controls. Compare [adaptive speech timing](packages/core/src/services/vad/adaptiveEndpoint.node.test.ts) with real pauses and background noise.
2. **Replay the same actions in other engines.** Start with Unity and Unreal. Require one result per request, identical stop behavior and no witness credit for a blocked action. Test [tracked seating](packages/engine/src/walk/trackedSeats.node.test.ts) separately in WebXR, visionOS, Quest, Android XR and PICO, including permission denial, lost tracking and missing labels.
3. **Extend beyond the visit.** Use the [six use cases](docs/interaction/README.md#common-feature-matrix) and [reference comparisons](docs/interaction/references.md) to prioritize read-only Scan context, host-authorized game events and shared stories. Require consent, attribution and deletion checks before keeping any new memories across visits.

## Phase 4: Performance and Scale

- [Measure fully cold startup and first audible reply independently](docs/interaction/latency.md). Publish per-target misses, failures and tail latency against the two-second goal separately from warm runs.
- [Runtime quality slider + auto-throttle](https://github.com/companionintelligence/companion-avatar/issues/59)
- [Foveated rendering + LOD](https://github.com/companionintelligence/companion-avatar/issues/60)
- [Performance HUD toggle](https://github.com/companionintelligence/companion-avatar/issues/61)
- [Performance regression tests](https://github.com/companionintelligence/companion-avatar/issues/66)
- [Docs: Performance tuning by device](https://github.com/companionintelligence/companion-avatar/issues/68)

## Phase 5: Process Polish

- [Dev workflow: PR checklist + health check script](https://github.com/companionintelligence/companion-avatar/issues/70)

