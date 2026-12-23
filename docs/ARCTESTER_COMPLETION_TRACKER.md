# ArcTester Completion Tracker

See the [lesson review guide](../content/lesson-drafts/README.md) for the draft catalog and outstanding checks.

## What the percentages mean

This tracker reports two different things and must not mix them:

1. **First usable release readiness** covers only the platform foundation and release acceptance gate (P-01 and P-02). Optional lesson-engine enhancements do not reduce this percentage.
2. **Full roadmap progress** includes the existing lesson-engine foundation and planned post-launch capabilities. It is a separate product-roadmap measure, not a release blocker count.

A task is marked Done only after implementation, tests/CI on its exact PR head, merge to `main`, and any required acceptance evidence. Green CI proves automated checks only; hosted deployment, real-account checks, accessibility and physical-device acceptance remain separate evidence.

No calendar ETA is shown. The previous 3–5 points/week forecast was based on unmeasured velocity and has been removed. Delivery timing will be estimated from concrete dependencies, active PRs, current CI/deployment evidence and explicit acceptance tasks—not an arbitrary points-per-week assumption.

## First usable release gate

| ID | Work item / completion evidence | Points | Status | Notes |
|---|---|---:|---|---|
| P-01 | Core student practice, question bank, exam, progress and admin workflows | 8 | Done | Existing roadmap Phases 0–8 are implemented; release acceptance is tracked separately |
| P-02 | Release audit, hosted smoke, real-account and physical-device acceptance | 5 | In progress | Must record each environment, exact build/commit, result and unresolved blocker |

**Release gate total:** 13 points.  
**Verified release-readiness progress:** 8 / 13 = 61.5% (shown rounded to 62%).  
**Remaining release gate:** P-02 only. This is the first usable/release-ready milestone; it is not a claim that every optional roadmap capability is complete.

## Existing lesson-engine foundation

These capabilities are already implemented and are included only in the full-roadmap view, not in the first-release gate.

| ID | Work item / evidence | Points | Status |
|---|---|---:|---|
| L-01 | Deterministic timeline, scene playback and four motion primitives | 5 | Done |
| L-02 | Visual keyframe editor, timed caption authoring and playback | 5 | Done |
| L-03 | Private versioned package delivery and web/mobile student playback | 5 | Done |
| L-04 | Account-scoped lesson content/audio, checksum validation and offline catalog/playback | 5 | Done |

## Post-launch roadmap (not first-release blockers)

| ID | Work item / completion evidence | Points | Status | Notes |
|---|---|---:|---|---|
| L-05 | Additional declarative primitives, transitions and deterministic cross-scene seeking | 5 | Done | PRs #276, #282, #289, #304, #326 and #327 merged shape morphing, web lesson-wide seek, camera pan/zoom authoring, connection path drawing and entrance transitions. Mobile lesson-wide seek and checkpoint-aware forward-seek blocking are covered in `mobile/src/components/StudentLessonLibrary.tsx` and `mobile/src/lessonPlayer.test.ts`; exact-head CI passed for all six feature PRs (Android CI also passed for #276 and #289) |
| L-06 | Waveform editing and robust audio-clock/timeline synchronization | 5 | In progress | Waveform cue editing, keyboard seeking, audio speed and mobile seek are implemented. Check clock drift against recorded narration on devices. |
| L-07 | Searchable asset registry with source, license, version, hash and accessibility metadata | 5 | Done | Metadata persistence, advisory quality audit, admin search API and Lesson Studio browser merged in PRs #306–#311 |
| L-08 | Reusable prediction, trace, matching/order, parameter-change and feedback interactions | 8 | In progress | Trace fields, numeric controls, server grading, private keys and checkpoint resume are implemented. Verify the complete interaction flow with published test content. |
| L-09 | End-to-end authoring: scene editing, preview, validation, export/import and publish/rollback | 8 | Done | PRs #331–#334 deliver source export, immutable version history/rollback, complete backup export and integrity-checked import as a fresh version. Exact-head CI passed and all PRs merged |
| L-10 | Shared visual-admin and MCP authoring/validation/review/publish services | 8 | Done | PRs #335–#339 share validation and publish transition, enforce review freshness/confirmation/scope, and verify successful/denied MCP audit outcomes. Exact-head CI passed and all PRs merged; factual lesson review remains a content-level gate |
| L-11 | Complete and review one Stack or Queue vertical-slice lesson | 5 | In progress | Six scenes with captions, three checkpoints and mixed-language narration text. Subject, language, pacing and syllabus reviews remain open. |
| L-12 | Expand reviewed ECET CSE lesson templates and subject coverage | 8 | In progress | Six subject drafts are staged under content/lesson-drafts. Review the vertical slice before publishing or expanding coverage. |
| L-13 | Low-end Android, slow-network, offline/reconnect, accessibility and reduced-motion acceptance | 5 | In progress | Browser navigation, reduced motion and offline resume have automated coverage. Physical Android, screen reader and reconnect checks remain open. |
| L-14 | Mastery-linked recommendations and learning-outcome evaluation | 8 | In progress | Recommendations use graded checkpoints and progress. Same-topic practice counts are descriptive. A student pilot remains open. |

## Full-roadmap snapshot

- Done: 9 items / 54 effort points (P-01, L-01 through L-05, L-07, L-09 and L-10).
- In progress: 7 items / 44 effort points (P-02, L-06, L-08 and L-11 through L-14).
- Not started: 0 items.
- Total currently scoped: 98 effort points.
- Full-roadmap verified progress: 54 / 98 = 55.1%.
- Remaining full-roadmap effort: 44 points.

The full-roadmap percentage is intentionally separate from the 62% first-release readiness figure. Post-launch items are visible for planning but are not prerequisites for the first usable release.

## Dependency-based delivery and verification

1. Close P-02 by completing the release audit against the exact candidate commit: production/preview smoke, real-account flows, and supported physical-device checks. Record evidence and blockers per environment.
2. Resolve any release-blocking defects in separately tracked fix PRs; do not hide them inside feature completion percentages.
3. Continue post-launch work by dependency: L-06 audio synchronization and L-07 asset metadata underpin richer authoring; L-08/L-09/L-10 build the interaction and production studio workflow; L-11 precedes scaling L-12; L-13 validates supported delivery; L-14 follows measured learning outcomes.
4. Update affected rows and evidence after each merged PR. Do not mark a task Done before exact-head CI and required acceptance evidence.
5. If a task is split, child estimates must not exceed the parent estimate unless scope is explicitly expanded.
6. Keep blocked/manual tasks visible. Do not silently mark deferred or optional work as required.

## Change control

Scope changes must be added with an estimate, status, milestone classification (release gate or post-launch), and dependency. The dashboard is a read-only view; this document and its matching typed tracker data in the same PR are canonical.


### L-09 immutable package recovery follow-up
- PR #333: complete immutable version export (manifest + scene/media bytes); merged as `307891e`.
- Current branch: `chatgpt/phase-l09-immutable-package-import` adds lossless private checkpoint-key export and import as a fresh immutable version, with object integrity checks, new object namespaces, transactional asset/key persistence, active-pointer compare-and-swap, and Lesson Studio import control.
- Import does not copy student progress or checkpoint-attempt history. It is restricted to the original lesson and 25 MB decoded payload.


### L-10 shared authoring services
- PR #335 (`chatgpt/phase-l10-shared-lesson-validation`) merged as `0bda4c4`; it extracts canonical script/storyboard validation into `lessonAuthoringService.ts`.
- Visual-admin draft publishing validation and Admin MCP `validate_lesson_draft` now call the same service. MCP can validate either a saved `lessonId` or a supplied script/storyboard pair without modifying or publishing content.
- Added parity and invalid-content tests. Broader shared review/publish orchestration and visual-admin/MCP parity remain in progress.

- PRs #336–#339 completed the shared publishing transition, exact-updatedAt review freshness checks, explicit MCP confirmation and `lessons:publish` scope, plus audit outcome tests. Human factual/syllabus/source/accessibility/license review remains mandatory for lesson publication.
