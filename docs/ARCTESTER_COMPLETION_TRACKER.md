# ArcTester Completion Tracker

**Last reconciled:** 2026-12-01  
**Main baseline:** Reconciled after merged PRs #280 and #286–#292.

## What the percentages mean

This tracker reports two different things and must not mix them:

1. **First usable release readiness** covers only the platform foundation and release acceptance gate (P-01 and P-02). Optional lesson-engine enhancements do not reduce this percentage.
2. **Full roadmap progress** includes the existing lesson-engine foundation and planned post-launch capabilities. It is a separate product-roadmap measure, not a release blocker count.

A task is marked Done only after implementation, tests/CI on its exact PR head, merge to `main`, and any required acceptance evidence. Green CI proves automated checks only; hosted deployment, real-account checks, accessibility and physical-device acceptance remain separate evidence.

No calendar ETA is shown. Delivery timing will be estimated from concrete dependencies, active PRs, current CI/deployment evidence and explicit acceptance tasks—not an arbitrary points-per-week assumption.

## First usable release gate

| ID | Work item / completion evidence | Points | Status | Notes |
|---|---|---:|---|---|
| P-01 | Core student practice, question bank, exam, progress and admin workflows | 8 | Done | Existing roadmap Phases 0–8 are implemented; release acceptance is tracked separately |
| P-02 | Release audit, hosted smoke, real-account and physical-device acceptance | 5 | In progress | Must record each environment, exact build/commit, result and unresolved blocker |

**Release gate total:** 13 points.  
**Verified release-readiness progress:** 8 / 13 = 61.5% (shown rounded to 62%).  
**Remaining release gate:** P-02 only. This is the first usable/release-ready milestone; it is not a claim that every optional roadmap capability is complete.

## Existing lesson-engine foundation

| ID | Work item / evidence | Points | Status | Notes |
|---|---|---:|---|---|
| L-01 | Deterministic timeline, scene playback and four motion primitives | 5 | Done | Includes deterministic item pulse cues (PR #286) |
| L-02 | Visual keyframe editor, timed caption authoring and playback | 5 | Done |  |
| L-03 | Private versioned package delivery and web/mobile student playback | 5 | Done |  |
| L-04 | Account-scoped lesson content/audio, checksum validation and offline catalog/playback | 5 | Done |  |

## Post-launch roadmap (not first-release blockers)

| ID | Work item / completion evidence | Points | Status | Notes |
|---|---|---:|---|---|
| L-05 | Additional declarative primitives, transitions and deterministic cross-scene seeking | 5 | In progress | PR #289 added diagram camera pan/zoom tracks. Remaining: richer shape/path primitives, transitions and cross-scene seeking acceptance |
| L-06 | Waveform editing and robust audio-clock/timeline synchronization | 5 | In progress | PR #290 added local waveform preview, seeking and caption timing overlays. Remaining: audio-clock authority, synchronized caption/animation playback and real-device drift validation |
| L-07 | Searchable asset registry with source, license, version, hash and accessibility metadata | 5 | Not started | Reuse existing storage; no new database without measured need |
| L-08 | Reusable prediction, trace, matching/order, parameter-change and feedback interactions | 8 | Not started | Reuse server-owned progress/mastery; no client-side scoring authority |
| L-09 | End-to-end authoring: scene editing, preview, validation, export/import and publish/rollback | 8 | Not started | Current editor is foundational, not a complete production studio |
| L-10 | Shared visual-admin and MCP authoring/validation/review/publish services | 8 | Not started | Same schemas, validators, authorization and audit trail |
| L-11 | Complete and review one Stack or Queue vertical-slice lesson | 5 | Not started | 5–8 scenes, reviewed Telugu-English narration, 3+ checkpoints, citations/source evidence |
| L-12 | Expand reviewed ECET CSE lesson templates and subject coverage | 8 | Not started | Scale only after the vertical slice is accepted |
| L-13 | Low-end Android, slow-network, offline/reconnect, accessibility and reduced-motion acceptance | 5 | Not started | Automated CI plus documented physical-device/manual results |
| L-14 | Mastery-linked recommendations and learning-outcome evaluation | 8 | Not started | Evidence-based recommendations; defer adaptive claims until evaluated |

## Full-roadmap snapshot

- Done: 5 items / 28 effort points (P-01 and L-01 through L-04).
- In progress: 3 items / 15 effort points (P-02, L-05 and L-06).
- Not started: 8 items / 55 effort points (L-07 through L-14).
- Total currently scoped: 98 effort points.
- Full-roadmap verified completed progress: 28 / 98 = 28.6%.
- Remaining full-roadmap effort: 70 points, including work in progress.

The full-roadmap percentage is intentionally separate from the 62% first-release readiness figure. Post-launch items are visible for planning but are not prerequisites for the first usable release. Partially implemented tasks remain In progress and do not count as completed points.

## Dependency-based delivery and verification

1. Close P-02 by completing the release audit against the exact candidate commit: production/preview smoke, real-account flows, and supported physical-device checks. Record evidence and blockers per environment.
2. Complete L-05 and L-06 with cross-platform parity and documented acceptance; do not mark either Done from partial feature delivery or CI alone.
3. Resolve any release-blocking defects in separately tracked fix PRs; do not hide them inside feature completion percentages.
4. Sequence remaining post-launch work by dependency: L-07 supports richer authoring; L-08/L-09/L-10 build the interaction and production studio workflow; L-11 precedes scaling L-12; L-13 validates supported delivery; L-14 follows measured learning outcomes.
5. Update affected rows and evidence after each merged PR. Do not mark a task Done before exact-head CI and required acceptance evidence.
6. If a task is split, child estimates must not exceed the parent estimate unless scope is explicitly expanded.
7. Keep blocked/manual tasks visible. Do not silently mark deferred or optional work as required.

## Change control

Scope changes must be added with an estimate, status, milestone classification (release gate or post-launch), and dependency. The dashboard is a read-only view; this document and its matching typed tracker data in the same PR are canonical.
