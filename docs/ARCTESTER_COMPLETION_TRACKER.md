# ArcTester Completion Tracker

**Scope:** the existing ArcTester platform release audit plus the Animated Learning Engine / Lesson Studio roadmap. This tracker is the source of truth for the admin dashboard. It is not a claim that every future idea is required for the first usable release.

**Last reconciled:** 2026-11-29  
**Main baseline:** `a05d409114927044bb53b707280732786d42b9dc` (PR #274 merged)

## How completion is measured

- Each work item has an effort estimate in points (1 = small, 3 = medium, 5 = large).
- Overall completion = effort points in **Done** items divided by all currently scoped effort points.
- **In progress** is not counted as complete. A task moves to Done only after implementation, tests/CI on its exact PR head, merge to `main`, and any stated manual acceptance evidence.
- A green CI run proves automated checks only. Hosted deployment, real-account checks, accessibility, and physical-device acceptance remain separate evidence.
- Remaining effort includes both In progress and Not started items.
- ETA is a planning range, not a promise: remaining points divided by an assumed delivery rate of **3–5 points per week**, with the slower/faster dates shown in the dashboard. Replace this assumption with measured velocity after at least three completed weekly intervals.
- Scope changes must be added here with an estimate and status; do not silently inflate the denominator or mark deferred ideas as required.

## Work items

| ID | Area | Work item / completion evidence | Points | Status | Notes |
|---|---|---|---:|---|---|
| P-01 | Platform | Core student practice, question bank, exam, progress and admin workflows | 8 | Done | Existing roadmap Phases 0–8 implemented; this does not imply all manual acceptance is complete |
| P-02 | Platform | Release audit, hosted smoke, real-account and physical-device acceptance | 5 | In progress | Roadmap Phase 10 / Phase 9 manual evidence remains outstanding; record each environment and result |
| L-01 | Lesson runtime | Deterministic timeline, scene playback and four motion primitives | 5 | Done | Implemented; see Animated Learning Engine plan |
| L-02 | Lesson authoring | Visual keyframe editor, timed caption authoring and playback | 5 | Done | Implemented baseline editor; not a complete studio |
| L-03 | Lesson delivery | Private versioned package delivery and web/mobile student playback | 5 | Done | Existing package-first delivery |
| L-04 | Offline lessons | Account-scoped lesson content/audio, checksum validation and offline catalog/playback | 5 | Done | PRs #271–#274 merged; Android CI passed on #274 |
| L-05 | Animation | Additional declarative primitives, transitions and deterministic cross-scene seeking | 5 | Not started | Shape morph, path draw, camera controls and richer scene transitions need explicit support/tests |
| L-06 | Audio | Waveform editing and robust audio-clock/timeline synchronization | 5 | Not started | Audio remains the timing authority; verify drift on real devices |
| L-07 | Assets | Searchable asset registry with source, license, version, hash and accessibility metadata | 5 | Not started | Reuse existing storage; no new database without a measured need |
| L-08 | Interactions | Reusable prediction, trace, matching/order, parameter-change and feedback interactions | 8 | Not started | Integrate with existing progress/mastery; no client-side scoring authority |
| L-09 | Studio | End-to-end authoring: scene editing, preview, validation, export/import and publish/rollback | 8 | Not started | Current editor is foundational, not the complete production studio |
| L-10 | Admin/MCP | Shared visual-admin and MCP authoring/validation/review/publish services | 8 | Not started | Same schemas, validators, authorization and audit trail; no parallel engine |
| L-11 | Content | Complete and review one Stack or Queue vertical-slice lesson | 5 | Not started | 5–8 scenes, reviewed Telugu-English narration, 3+ checkpoints, citations/source evidence |
| L-12 | Content | Expand reviewed ECET CSE lesson templates and subject coverage | 8 | Not started | Scale only after the vertical slice is accepted |
| L-13 | Quality | Low-end Android, slow-network, offline/reconnect, accessibility and reduced-motion acceptance | 5 | Not started | Automated CI plus documented physical-device/manual results |
| L-14 | Learning | Mastery-linked recommendations and learning-outcome evaluation | 8 | Not started | Evidence-based recommendations; defer adaptive claims until evaluated |

## Current status snapshot

- Done: 5 items / 28 effort points.
- In progress: 1 item / 5 effort points.
- Not started: 10 items / 65 effort points.
- Total scoped effort: 98 points.
- Verified completion: 28 / 98 = 28.6% (shown rounded to 29% in the dashboard).
- Remaining effort: 70 points.
- Planning ETA at 3–5 points/week: approximately 14–24 weeks from the last reconciliation date. This is a rough planning range, not a delivery commitment; recalibrate from actual merged work.

## Update procedure

1. After each merged PR, update the affected row(s), evidence/PR link, and last-reconciled date.
2. Keep a task In progress until all required acceptance evidence exists.
3. Recalculate totals and ETA from the table; dashboard values must use the same item data.
4. If a task is split, replace it with child tasks whose point total does not exceed the original estimate unless scope is explicitly expanded.
5. Keep blocked/manual tasks visible; never silently mark them done.
6. The dashboard is a read-only view. The canonical task edits happen in this document and the matching typed tracker data file in the same PR.
